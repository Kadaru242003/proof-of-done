// Fetch layer: gathers everything extractEvidence needs, through an injected requester.
// In Forge the requester wraps api.asApp().requestJira; in tests it serves fixtures.
import { parseCriteria } from './criteria';
import { extractEvidence, buildSnapshot, requiredFieldIds } from './evidence';
import { PROJECT_KEY } from './seedPlan';

const BASE_FIELDS = ['summary', 'description', 'issuelinks', 'attachment', 'issuetype', 'status', 'resolution'];

async function getJson(requester, path, init) {
  const res = await requester(path, init);
  if (!res.ok) throw new Error(`Jira ${res.status} on ${String(path).split('?')[0]}`);
  return res.json();
}

async function allChangelog(requester, issueKey) {
  const values = [];
  let startAt = 0;
  for (let page = 0; page < 20; page++) { // hard stop: 2,000 changelog entries
    const r = await getJson(requester, `/rest/api/3/issue/${encodeURIComponent(issueKey)}/changelog?startAt=${startAt}&maxResults=100`);
    values.push(...(r.values || []));
    if (r.isLast || !r.values?.length) break;
    startAt += r.values.length;
  }
  return { values };
}

async function statusCategoriesOf(requester) {
  const statuses = await getJson(requester, '/rest/api/3/status');
  return Object.fromEntries(statuses.map((s) => [String(s.id), s.statusCategory?.key]));
}

async function resolutionsOf(requester, keys) {
  if (!keys.length) return {};
  const r = await getJson(requester, '/rest/api/3/search/jql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jql: `key in (${keys.map((k) => `"${k}"`).join(',')})`, fields: ['resolution'], maxResults: keys.length }),
  });
  const out = Object.fromEntries(keys.map((k) => [k, null]));
  for (const i of r.issues || []) out[i.key] = i.fields?.resolution?.name ?? null;
  return out;
}

// Requirements and check records live in Jira issue properties, so they survive app reinstalls.
export const PROP_REQUIREMENTS = 'proof-of-done-requirements';
export const PROP_CHECKS = 'proof-of-done-checks';
// The human override is read alongside the evidence but is never part of it (not in the snapshot or hash).
export const PROP_OVERRIDE = 'proof-of-done-override';

// Audit comments: check records and overrides store no account IDs. Each points to a Jira comment the app
// posted, which mentions the person. A record counts only while its comment exists. Names are read live.
export const AUDIT_PREFIX = 'Proof of Done ';
function mentionOf(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'mention' && node.attrs?.id) return node.attrs.id;
  for (const c of node.content || []) { const m = mentionOf(c); if (m) return m; }
  return null;
}
const textOf = (node) => (node?.type === 'text' ? node.text || '' : (node?.content || []).map(textOf).join(''));
// Words an agent uses when it says work is finished. Used only to show the claim next to the evidence;
// comments never count as evidence and never change a verdict.
export const CLAIM_WORDS = /\b(done|complete|completed|ready to close|ready for review|implemented|fixed|merged|resolved|shipped)\b/i;

// One pass over the comments: the app's audit comments (by id, with the person they mention) and the latest
// comment from an app account that claims the work is done. Read live, never stored.
async function readComments(requester, key) {
  const audit = {};
  let agentClaim = null;
  let startAt = 0;
  for (let page = 0; page < 10; page++) { // hard stop: 1,000 comments
    const r = await getJson(requester, `/rest/api/3/issue/${key}/comment?startAt=${startAt}&maxResults=100`);
    for (const c of r.comments || []) {
      const text = textOf(c.body).trim();
      if (text.startsWith(AUDIT_PREFIX)) {
        // Only comments the app itself posted count as audit comments. A person can type the same words,
        // but their comment is not an app account's, so it never counts.
        if (c.author?.accountType === 'app') audit[String(c.id)] = { accountId: mentionOf(c.body), text };
        continue;
      }
      if (c.author?.accountType === 'app' && CLAIM_WORDS.test(text)) {
        const at = c.created || null;
        if (!agentClaim || String(at) > String(agentClaim.at)) agentClaim = { at, text: text.length > 200 ? `${text.slice(0, 197)}...` : text };
      }
    }
    const n = (r.comments || []).length;
    if (!n || startAt + n >= (r.total ?? 0)) break;
    startAt += n;
  }
  return { audit, agentClaim };
}
const isSeeded = (c) => c?.source === 'seed' || c?.by === 'seed';
// Seeded check records count without a comment only on the demo project, where the seed wrote them.
const seededCounts = (issueKey, c) => isSeeded(c) && String(issueKey).startsWith(`${PROJECT_KEY}-`);
// A record counts only if its audit comment says the same thing: same check and result, or for an override,
// the same evidence. Reusing another record's comment id does not work.
const checkAudited = (c, audit) => {
  const a = c?.commentId ? audit[String(c.commentId)] : null;
  return Boolean(a && a.text.startsWith(`${AUDIT_PREFIX}check recorded by`) && a.text.includes(`: ${c.name} ${c.result}`));
};
const overrideAudited = (o, audit) => {
  const a = o?.commentId ? audit[String(o.commentId)] : null;
  return Boolean(a && a.text.startsWith(`${AUDIT_PREFIX}override by`) && a.text.includes(`evidence ${String(o.hash).slice(0, 8)}`));
};
// The description mentions acceptance criteria, but no list was found under an exact "Acceptance criteria" heading.
const MENTIONS_CRITERIA = /acceptance\s+criteria|definition\s+of\s+done/i;

// store (optional, tests): { getRequirements(key), getChecks(key) } overrides the issue properties.
export async function collect(issueKey, { requester, store } = {}) {
  const key = encodeURIComponent(issueKey);
  const [first, remotelinks, changelog, statusCategories] = await Promise.all([
    getJson(requester, `/rest/api/3/issue/${key}?fields=${BASE_FIELDS.join(',')}&properties=${PROP_REQUIREMENTS},${PROP_CHECKS},${PROP_OVERRIDE}`),
    getJson(requester, `/rest/api/3/issue/${key}/remotelink`),
    allChangelog(requester, issueKey),
    statusCategoriesOf(requester),
  ]);
  const requirements = (store ? await store.getRequirements(issueKey) : first.properties?.[PROP_REQUIREMENTS]) || {};
  const rawOverride = store?.getOverride ? await store.getOverride(issueKey) : first.properties?.[PROP_OVERRIDE];
  const rawChecks = (store ? await store.getChecks(issueKey) : first.properties?.[PROP_CHECKS]) || [];
  // If comments cannot be read, audited records do not count (fail closed) and no claim is shown.
  let audit = {};
  let agentClaim = null;
  try { ({ audit, agentClaim } = await readComments(requester, key)); } catch { audit = {}; agentClaim = null; }
  const checkRecords = rawChecks.filter((c) => seededCounts(issueKey, c) || checkAudited(c, audit));
  const uncountedChecks = rawChecks.length - checkRecords.length;
  const override = rawOverride && rawOverride.hash && rawOverride.reason ? {
    at: rawOverride.at, reason: rawOverride.reason, hash: rawOverride.hash, verdictAtTime: rawOverride.verdictAtTime || null,
    commentId: rawOverride.commentId || null,
    auditOk: overrideAudited(rawOverride, audit),
    accountId: audit[String(rawOverride.commentId)]?.accountId || null, // read live from the comment, never stored
  } : null;
  const checkAuthors = Object.fromEntries(checkRecords.filter((c) => c.commentId).map((c) => [String(c.commentId), audit[String(c.commentId)]?.accountId || null]));
  const extra = requiredFieldIds(requirements).filter((f) => !BASE_FIELDS.includes(f));
  let issue = first;
  if (extra.length) {
    const more = await getJson(requester, `/rest/api/3/issue/${key}?fields=${extra.join(',')}`);
    issue = { ...first, fields: { ...first.fields, ...more.fields } };
  }
  const linkedKeys = [...new Set((issue.fields?.issuelinks || []).map((l) => (l.outwardIssue || l.inwardIssue)?.key).filter(Boolean))].sort();
  const linkedResolutions = await resolutionsOf(requester, linkedKeys);
  const criteria = parseCriteria(issue.fields?.description);
  // Only links that point at a /wiki/ address need the site's own host, so the extra call is rare.
  let siteHost = null;
  if ((remotelinks || []).some((r) => /\/wiki\//.test(String(r.object?.url || '')))) {
    // If server info cannot be read, nothing is labelled as this site's Confluence: links stay plain web links.
    try { siteHost = new URL((await getJson(requester, '/rest/api/3/serverInfo')).baseUrl).hostname; } catch { siteHost = null; }
  }
  const evidence = extractEvidence({ issue, remotelinks, changelog, statusCategories, linkedResolutions, checkRecords, requirements, siteHost });
  const { snapshot, hash } = buildSnapshot({ issueKey: issue.key, criteria, requirements, evidence });
  const criteriaHint = !criteria.length && MENTIONS_CRITERIA.test(textOf(issue.fields?.description || {}));
  return { issueKey: issue.key, summary: issue.fields?.summary, status: issue.fields?.status?.name, criteria, requirements, evidence, snapshot, hash, override, rawChecks, uncountedChecks, checkAuthors, agentClaim, criteriaHint };
}
