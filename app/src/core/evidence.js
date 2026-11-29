// Pure evidence extraction and snapshot building. No network calls here, so it is fully testable.
// Comments are deliberately NOT evidence: verdicts never come from matching words in free text.
import { hashOf, sortBy } from './canonical';

export const RULES_VERSION = 'r2'; // r2: Confluence titles confirmed by a viewer with access
const CONFLUENCE_APP = 'com.atlassian.confluence';

function domainOf(url) {
  try { return new URL(url).hostname; } catch { return null; }
}

// Jira shows the app a placeholder title ("Wiki Page") for Confluence pages the app cannot see.
export const isPlaceholderTitle = (r) => {
  const t = String(r?.object?.title || '').trim();
  return !t || t === 'Wiki Page' || (r?.relationship && t === r.relationship);
};

// viewerTitles: { [remoteLinkId]: { title } } saved when someone with access to the page opened the panel.
// titleSource: 'link' (Jira gave the app the title), 'viewer' (confirmed by a viewer with access),
// 'unconfirmed' (placeholder, no viewer has confirmed it yet, so it matches nothing).
export function remoteLinksOf(remotelinks, viewerTitles = {}) {
  return sortBy((remotelinks || []).map((r) => {
    const source = r.application?.type === CONFLUENCE_APP ? 'confluence' : 'web';
    let title = r.object?.title || '';
    let titleSource = 'link';
    if (source === 'confluence' && isPlaceholderTitle(r)) {
      const v = viewerTitles?.[String(r.id)]?.title;
      title = v || '';
      titleSource = v ? 'viewer' : 'unconfirmed';
    }
    return { id: String(r.id), title, titleSource, url: r.object?.url || null, source, domain: domainOf(r.object?.url) };
  }), 'id');
}

export function issueLinksOf(issuelinks, linkedResolutions = {}) {
  return sortBy((issuelinks || []).map((l) => {
    const outward = Boolean(l.outwardIssue);
    const other = l.outwardIssue || l.inwardIssue || {};
    return {
      id: String(l.id),
      type: l.type?.name || null,
      relation: outward ? l.type?.outward : l.type?.inward,
      otherKey: other.key || null,
      otherType: other.fields?.issuetype?.name || null,
      otherStatusCategory: other.fields?.status?.statusCategory?.key || null,
      otherResolution: other.key ? (linkedResolutions[other.key] ?? null) : null,
    };
  }), 'id');
}

export function attachmentsOf(attachments) {
  return sortBy((attachments || []).map((a) => ({ id: String(a.id), filename: a.filename })), 'id');
}

// Which requested fields have a value. Only presence counts, never the content.
export function fieldsOf(issueFields, fieldIds = []) {
  const out = {};
  for (const id of [...new Set(fieldIds)].sort()) {
    const v = issueFields?.[id];
    out[id] = !(v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0));
  }
  return out;
}

export function checksOf(records) {
  return [...(records || [])]
    .map((c) => ({ name: c.name, result: c.result, at: c.at, link: c.link || null, commentId: c.commentId || null }))
    .sort((a, b) => (a.at === b.at ? a.name.localeCompare(b.name) : a.at.localeCompare(b.at)));
}

// First time the item entered an In Progress-category status. Null if never.
export function startedAtOf(changelog, statusCategories) {
  const moves = [];
  for (const h of changelog?.values || []) {
    for (const item of h.items || []) {
      if (item.field === 'status' && statusCategories?.[item.to] === 'indeterminate') moves.push(h.created);
    }
  }
  return moves.sort((a, b) => Date.parse(a) - Date.parse(b))[0] || null;
}

// Field IDs that requirements refer to, so the fetch layer knows what to request.
export function requiredFieldIds(requirements = {}) {
  return Object.values(requirements).filter((r) => r?.type === 'fieldSet').map((r) => r.fieldId);
}

export function extractEvidence({ issue, remotelinks, changelog, statusCategories, linkedResolutions, checkRecords, requirements, viewerTitles }) {
  const f = issue?.fields || {};
  return {
    remoteLinks: remoteLinksOf(remotelinks, viewerTitles),
    issueLinks: issueLinksOf(f.issuelinks, linkedResolutions),
    attachments: attachmentsOf(f.attachment),
    fields: fieldsOf(f, requiredFieldIds(requirements)),
    checks: checksOf(checkRecords),
    startedAt: startedAtOf(changelog, statusCategories),
  };
}

// The snapshot is everything a verdict may depend on. Status and computed-at time are excluded, and so is
// startedAt (derived from status moves, not used by any rule), so moving an item never changes its hash.
export function buildSnapshot({ issueKey, criteria, requirements, evidence: full }) {
  const { startedAt, ...evidence } = full; // eslint-disable-line no-unused-vars
  const reqs = {};
  for (const id of Object.keys(requirements || {}).sort()) reqs[id] = requirements[id];
  const snapshot = {
    rulesVersion: RULES_VERSION,
    issueKey,
    criteria: sortBy(criteria.map((c) => ({ id: c.id, text: c.text })), 'id'),
    requirements: reqs,
    evidence,
  };
  return { snapshot, hash: hashOf(snapshot) };
}
