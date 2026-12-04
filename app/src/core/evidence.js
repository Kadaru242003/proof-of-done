// Pure evidence extraction and snapshot building. No network calls here, so it is fully testable.
// Comments are deliberately NOT evidence: verdicts never come from matching words in free text.
import { hashOf, sortBy } from './canonical';

export const RULES_VERSION = 'r4'; // r4: blockers by link direction, wildcard attachment names; r3: Confluence link sources
const CONFLUENCE_APP = 'com.atlassian.confluence';

function domainOf(url) {
  try { return new URL(url).hostname; } catch { return null; }
}

// Jira gives the app a placeholder title ("Wiki Page") for Confluence pages linked through Jira's own
// Confluence flow, because the app cannot open them. Those links match nothing, and the reason says why.
export const isPlaceholderTitle = (r) => {
  const t = String(r?.object?.title || '').trim();
  return !t || t === 'Wiki Page' || (r?.relationship && t === r.relationship);
};

const hostOf = (url) => { try { return new URL(url).hostname; } catch { return null; } };
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return ''; } };

// source: 'confluence' (Jira's Confluence link), 'confluence-web' (a web link to this site's Confluence,
// title as entered by the person who added it), or 'web'. titleSource: 'link' or 'hidden' (placeholder).
// siteHost: this site's own host from Jira's server info. Link 'self' addresses can point at Atlassian's API
// gateway when the app reads Jira, so they cannot tell which site a link belongs to.
export function remoteLinksOf(remotelinks, siteHost = null) {
  return sortBy((remotelinks || []).map((r) => {
    const url = r.object?.url || null;
    const appLink = r.application?.type === CONFLUENCE_APP;
    const sameSiteWiki = !appLink && Boolean(url) && Boolean(siteHost) && hostOf(url) === siteHost && pathOf(url).startsWith('/wiki/');
    const source = appLink ? 'confluence' : sameSiteWiki ? 'confluence-web' : 'web';
    const hidden = appLink && isPlaceholderTitle(r);
    return { id: String(r.id), title: hidden ? '' : (r.object?.title || ''), titleSource: hidden ? 'hidden' : 'link', url, source, domain: domainOf(url) };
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
      // inward: the other item is on the inward side, e.g. it blocks this one.
      direction: outward ? 'outward' : 'inward',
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

export function extractEvidence({ issue, remotelinks, changelog, statusCategories, linkedResolutions, checkRecords, requirements, siteHost }) {
  const f = issue?.fields || {};
  return {
    remoteLinks: remoteLinksOf(remotelinks, siteHost),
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
