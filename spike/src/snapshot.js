// Builds the Jira-side evidence snapshot for an issue and hashes it.
// Same data in -> same hash out. Timestamps of "when we computed" are never included.
import api, { route } from '@forge/api';
import { createHash } from 'crypto';

const RULES_VERSION = 'spike-1';

// Canonical JSON: object keys sorted at every level, so key order never changes the hash.
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value === undefined ? null : value);
}

export function hashOf(snapshot) {
  return createHash('sha256').update(canonical(snapshot)).digest('hex');
}

async function getJson(path) {
  const res = await api.asApp().requestJira(path, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Jira ${res.status} on ${path}`);
  return res.json();
}

export async function buildSnapshot(issueKey) {
  const issue = await getJson(route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,issuelinks,comment`);
  const remote = await getJson(route`/rest/api/3/issue/${issueKey}/remotelink`);
  const f = issue.fields;
  const snapshot = {
    rulesVersion: RULES_VERSION,
    key: issue.key,
    summary: f.summary,
    description: f.description || null,
    comments: (f.comment?.comments || [])
      .map((c) => ({ id: c.id, updated: c.updated }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    links: (f.issuelinks || [])
      .map((l) => {
        const other = l.outwardIssue || l.inwardIssue;
        return { id: l.id, type: l.type?.name, other: other?.key, otherStatus: other?.fields?.status?.name };
      })
      .sort((a, b) => a.id.localeCompare(b.id)),
    remoteLinks: (remote || [])
      .map((r) => ({ id: String(r.id), url: r.object?.url }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
  // Status is deliberately NOT in the hash: the gate runs during a status change.
  return { snapshot, hash: hashOf(snapshot), status: f.status?.name };
}
