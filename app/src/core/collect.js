// Fetch layer: gathers everything extractEvidence needs, through an injected requester.
// In Forge the requester wraps api.asApp().requestJira; in tests it serves fixtures.
import { parseCriteria } from './criteria';
import { extractEvidence, buildSnapshot, requiredFieldIds } from './evidence';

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

// store: { getRequirements(key), getChecks(key) }
export async function collect(issueKey, { requester, store }) {
  const requirements = (await store.getRequirements(issueKey)) || {};
  const checkRecords = (await store.getChecks(issueKey)) || [];
  const fields = [...BASE_FIELDS, ...requiredFieldIds(requirements)].join(',');
  const [issue, remotelinks, changelog, statusCategories] = await Promise.all([
    getJson(requester, `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=${fields}`),
    getJson(requester, `/rest/api/3/issue/${encodeURIComponent(issueKey)}/remotelink`),
    allChangelog(requester, issueKey),
    statusCategoriesOf(requester),
  ]);
  const linkedKeys = [...new Set((issue.fields?.issuelinks || []).map((l) => (l.outwardIssue || l.inwardIssue)?.key).filter(Boolean))].sort();
  const linkedResolutions = await resolutionsOf(requester, linkedKeys);
  const criteria = parseCriteria(issue.fields?.description);
  const evidence = extractEvidence({ issue, remotelinks, changelog, statusCategories, linkedResolutions, checkRecords, requirements });
  const { snapshot, hash } = buildSnapshot({ issueKey: issue.key, criteria, requirements, evidence });
  return { issueKey: issue.key, summary: issue.fields?.summary, status: issue.fields?.status?.name, criteria, requirements, evidence, snapshot, hash };
}
