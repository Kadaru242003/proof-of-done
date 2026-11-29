// Keeps stored verdicts fresh when Jira changes. Rules only, never AI.
// An event can change the verdict of the item itself and of items linked to it (a blocker resolved,
// a linked task closed), so both are rechecked. Items without accepted requirements are skipped.
import { freshVerdict } from './state';
import { PROP_REQUIREMENTS } from './collect';

export const MAX_LINKED = 20;
const KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

async function getJson(requester, path) {
  const res = await requester(path, { headers: { Accept: 'application/json' } });
  return res.ok ? res.json() : null;
}

// Key, linked keys and whether the item has accepted requirements, in one call.
async function lookup(requester, idOrKey) {
  const i = await getJson(requester, `/rest/api/3/issue/${encodeURIComponent(idOrKey)}?fields=issuelinks&properties=${PROP_REQUIREMENTS}`);
  if (!i?.key) return null;
  const reqs = i.properties?.[PROP_REQUIREMENTS] || {};
  const linked = (i.fields?.issuelinks || []).map((l) => (l.outwardIssue || l.inwardIssue)?.key).filter(Boolean);
  return { key: i.key, hasRequirements: Object.keys(reqs).length > 0, linked };
}

// The issues an event may have changed the verdict of: ids or keys, before filtering.
export function touchedBy(event) {
  const t = String(event?.eventType || '');
  if (t.includes('issuelink')) {
    // Accept both the nested and the flat payload shape.
    const l = event?.issueLink || event || {};
    return [l.sourceIssueId, l.destinationIssueId].filter(Boolean).map(String);
  }
  if (t.includes('comment') || t.includes('issue')) return [event?.issue?.key || event?.issue?.id].filter(Boolean).map(String);
  return [];
}

/** d: { requester, verdicts }, fresh: injected for tests */
export async function recomputeForEvent(event, d, fresh = freshVerdict) {
  const started = Date.now();
  const roots = touchedBy(event);
  const targets = new Set();
  const seen = new Set();
  const consider = async (idOrKey, followLinks) => {
    const info = await lookup(d.requester, idOrKey);
    if (!info || seen.has(info.key)) return;
    seen.add(info.key);
    if (info.hasRequirements) targets.add(info.key);
    // A changed item can change the verdict of items that link to it, one hop out.
    if (followLinks) for (const k of info.linked.slice(0, MAX_LINKED)) if (KEY.test(k)) await consider(k, false);
  };
  // For link events both ends are roots, so there is no need to walk further.
  const follow = !String(event?.eventType || '').includes('issuelink');
  for (const r of roots) await consider(r, follow);
  const out = [];
  for (const key of targets) {
    try {
      const { record } = await fresh(key, d);
      out.push({ key, verdict: record.verdict });
    } catch (e) {
      out.push({ key, error: String(e?.message || e) });
    }
  }
  return { eventType: event?.eventType || null, checked: seen.size, recomputed: out, ms: Date.now() - started };
}
