// Panel state and edits, with all side effects injected. Used by the resolver and the Verifier action.
import { collect, PROP_REQUIREMENTS, PROP_CHECKS, PROP_OVERRIDE, PROP_LINK_TITLES } from './collect';
import { isPlaceholderTitle } from './evidence';
import { evaluate } from './verdict';
import { validateRequirement, suggestRequirements } from './llmSuggest';
import { RULES_VERSION } from './evidence';

// Reuse the stored verdict when the evidence hash is unchanged, so the words never drift.
export function verdictFor(collected, stored) {
  if (stored && stored.hash === collected.hash && stored.rulesVersion === RULES_VERSION) return { record: stored, reused: true };
  const { verdict, results, explanation } = evaluate(collected);
  return {
    record: { hash: collected.hash, rulesVersion: RULES_VERSION, verdict, results, explanation, computedAt: new Date().toISOString() },
    reused: false,
  };
}

// An override counts only for the exact evidence it was given for.
// An override counts only for the exact evidence it was given for, and only while its audit comment exists.
export function overrideStatus(collected) {
  const o = collected.override;
  if (!o) return null;
  const sameEvidence = o.hash === collected.hash;
  return {
    at: o.at, reason: o.reason, verdictAtTime: o.verdictAtTime, accountId: o.accountId,
    valid: sameEvidence && o.auditOk,
    whyInvalid: !o.auditOk ? 'audit-comment-missing' : !sameEvidence ? 'evidence-changed' : null,
  };
}

// Display names are looked up live and never stored.
async function namesFor(accountIds, d) {
  const out = {};
  for (const id of [...new Set(accountIds.filter(Boolean))]) {
    out[id] = d.displayName ? await d.displayName(id).catch(() => null) : null;
  }
  return out;
}

export async function freshVerdict(issueKey, d) {
  const collected = await collect(issueKey, { requester: d.requester });
  const { record, reused } = verdictFor(collected, await d.verdicts.get(issueKey));
  if (!reused) await d.verdicts.set(issueKey, record);
  return { collected, record };
}

/**
 * d: { requester, verdicts: { get, set }, planForIssue(issueKey), suggestDeps }
 */
export async function getPanelState(issueKey, d) {
  const { collected, record } = await freshVerdict(issueKey, d);
  const pending = collected.criteria.filter((c) => !collected.requirements[c.id]);
  let suggestions = {};
  let suggestMeta = null;
  if (pending.length) {
    const plan = await d.planForIssue(issueKey);
    const r = await suggestRequirements({ summary: collected.summary, criteria: pending, plan }, d.suggestDeps);
    suggestions = r.suggestions;
    suggestMeta = r.meta;
  }
  return {
    issueKey: collected.issueKey,
    criteria: collected.criteria,
    accepted: collected.requirements,
    suggestions,
    suggestMeta,
    evidence: collected.evidence,
    verdict: record,
    override: await (async () => {
      const o = overrideStatus(collected);
      if (!o) return null;
      const names = await namesFor([o.accountId], d);
      const { accountId, ...rest } = o; // eslint-disable-line no-unused-vars
      return { ...rest, byName: names[accountId] || null };
    })(),
    checkRecordedBy: await (async () => {
      const names = await namesFor(Object.values(collected.checkAuthors || {}), d);
      return Object.fromEntries(Object.entries(collected.checkAuthors || {}).map(([cid, acc]) => [cid, names[acc] || null]));
    })(),
    uncountedChecks: collected.uncountedChecks || 0,
    // No criteria section but accepted requirements: the section was removed after evidence was set up.
    criteriaRemoved: !collected.criteria.length && Object.keys(collected.requirements || {}).length > 0,
  };
}

function putProperty(d, issueKey, prop, value) {
  return d.requester(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/properties/${prop}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(value),
  }).then((res) => { if (!res.ok) throw new Error(`Jira ${res.status} saving ${prop}`); });
}

// Accepts requirements for the given criteria. Only IDs present in the current description, only valid shapes.
export async function acceptRequirements(issueKey, proposed, d) {
  const collected = await collect(issueKey, { requester: d.requester });
  const ids = new Set(collected.criteria.map((c) => c.id));
  const next = { ...collected.requirements };
  const rejected = [];
  for (const [id, req] of Object.entries(proposed || {})) {
    const clean = ids.has(id) ? validateRequirement(req) : null;
    if (clean) next[id] = clean; else rejected.push(id);
  }
  // Drop requirements whose criterion no longer exists in the description.
  for (const id of Object.keys(next)) if (!ids.has(id)) delete next[id];
  await putProperty(d, issueKey, PROP_REQUIREMENTS, next);
  const state = await getPanelState(issueKey, d);
  return { ...state, rejected };
}

// Posts the audit comment that names the person, and returns its id. Only the id is stored by the app.
async function postAudit(d, issueKey, accountId, before, after) {
  const body = {
    body: {
      type: 'doc', version: 1,
      content: [{ type: 'paragraph', content: [
        { type: 'text', text: before },
        { type: 'mention', attrs: { id: accountId } },
        { type: 'text', text: after },
      ] }],
    },
  };
  const res = await d.requester(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Could not post the audit comment (Jira ${res.status}). Nothing was recorded.`);
  const id = (await res.json())?.id;
  if (!id) throw new Error('Jira did not return the audit comment id. Nothing was recorded.');
  return String(id);
}

const CHECK_NAME = /^.{1,60}$/;
export async function recordCheck(issueKey, { name, result, link }, accountId, d) {
  if (!CHECK_NAME.test(String(name || '').trim())) throw new Error('Check name must be 1 to 60 characters.');
  if (!['PASS', 'FAIL'].includes(result)) throw new Error('Result must be PASS or FAIL.');
  let cleanLink = null;
  if (link) {
    try { const u = new URL(link); if (['http:', 'https:'].includes(u.protocol)) cleanLink = u.toString(); } catch { cleanLink = null; }
    if (!cleanLink) throw new Error('Link must be an http or https URL.');
  }
  if (!accountId) throw new Error('Recording a check needs a signed-in person.');
  const collected = await collect(issueKey, { requester: d.requester });
  const clean = String(name).trim();
  const commentId = await postAudit(d, issueKey, accountId, `Proof of Done check recorded by `, `: ${clean} ${result}${cleanLink ? ` (${cleanLink})` : ''}.`);
  // Keep every stored record, counted or not, and add the new one. No account ID is stored.
  const records = [...collected.rawChecks, { name: clean, result, at: new Date().toISOString(), link: cleanLink, commentId }];
  await putProperty(d, issueKey, PROP_CHECKS, records);
  return getPanelState(issueKey, d);
}

// Human override: a written reason, tied to the evidence hash at this moment. Also posted as a comment.
export const REASON_MIN = 10;
export const REASON_MAX = 500;
export async function recordOverride(issueKey, { reason }, accountId, d) {
  const text = String(reason || '').replace(/\s+/g, ' ').trim();
  if (text.length < REASON_MIN) throw new Error(`Give a reason of at least ${REASON_MIN} characters.`);
  if (text.length > REASON_MAX) throw new Error(`Keep the reason under ${REASON_MAX} characters.`);
  if (!accountId) throw new Error('An override needs a signed-in person.');
  const { collected, record } = await freshVerdict(issueKey, d);
  if (record.verdict === 'verified') throw new Error('This work item is already verified. Nothing to override.');
  const commentId = await postAudit(d, issueKey, accountId, 'Proof of Done override by ', ` (verdict was ${record.verdict}). Reason: ${text}`);
  // No account ID is stored: the name comes from the audit comment, read live.
  await putProperty(d, issueKey, PROP_OVERRIDE, { at: new Date().toISOString(), reason: text, hash: collected.hash, verdictAtTime: record.verdict, commentId });
  return getPanelState(issueKey, d);
}

// Saves Confluence page titles that a viewer with access could see and the app could not.
// Accepted only for Confluence links on this item whose title the app sees as a placeholder.
// Stores no account data: just the link id, the title and when it was confirmed.
const CONFLUENCE_APP = 'com.atlassian.confluence';
export async function confirmLinkTitles(issueKey, titles, d) {
  const collected = await collect(issueKey, { requester: d.requester });
  const byId = Object.fromEntries((collected.remotelinks || []).map((r) => [String(r.id), r]));
  const current = collected.viewerTitles || {};
  const next = {};
  for (const [id, v] of Object.entries(current)) if (byId[id]) next[id] = v; // drop titles for links that are gone
  let changed = Object.keys(next).length !== Object.keys(current).length;
  for (const [id, raw] of Object.entries(titles || {})) {
    const r = byId[String(id)];
    const title = String(raw || '').trim();
    if (!r || r.application?.type !== CONFLUENCE_APP || !isPlaceholderTitle(r)) continue;
    if (!title || title.length > 255 || title === 'Wiki Page') continue;
    if (next[id]?.title === title) continue;
    next[id] = { title, confirmedAt: new Date().toISOString() };
    changed = true;
  }
  if (changed) await putProperty(d, issueKey, PROP_LINK_TITLES, next);
  return getPanelState(issueKey, d);
}

// For the Verifier: the stored verdict only if it still matches the evidence.
export async function verdictForAgent(issueKey, d) {
  const collected = await collect(issueKey, { requester: d.requester });
  const stored = await d.verdicts.get(issueKey);
  if (!stored) return { status: 'none', issueKey: collected.issueKey };
  if (stored.hash !== collected.hash || stored.rulesVersion !== RULES_VERSION) return { status: 'stale', issueKey: collected.issueKey };
  const o = overrideStatus(collected);
  let override = null;
  if (o && o.valid) {
    const names = await namesFor([o.accountId], d);
    override = { at: o.at, reason: o.reason, valid: true, byName: names[o.accountId] || null };
  }
  return { status: 'current', issueKey: collected.issueKey, verdict: stored.verdict, explanation: stored.explanation, override };
}
