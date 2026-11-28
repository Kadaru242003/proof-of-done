// Panel state and edits, with all side effects injected. Used by the resolver and the Verifier action.
import { collect, PROP_REQUIREMENTS, PROP_CHECKS } from './collect';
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

async function freshVerdict(issueKey, d) {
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

const CHECK_NAME = /^.{1,60}$/;
export async function recordCheck(issueKey, { name, result, link }, accountId, d) {
  if (!CHECK_NAME.test(String(name || '').trim())) throw new Error('Check name must be 1 to 60 characters.');
  if (!['PASS', 'FAIL'].includes(result)) throw new Error('Result must be PASS or FAIL.');
  let cleanLink = null;
  if (link) {
    try { const u = new URL(link); if (['http:', 'https:'].includes(u.protocol)) cleanLink = u.toString(); } catch { cleanLink = null; }
    if (!cleanLink) throw new Error('Link must be an http or https URL.');
  }
  const collected = await collect(issueKey, { requester: d.requester });
  const records = [...collected.evidence.checks, { name: String(name).trim(), result, at: new Date().toISOString(), by: accountId, link: cleanLink }];
  await putProperty(d, issueKey, PROP_CHECKS, records);
  return getPanelState(issueKey, d);
}

// For the Verifier: the stored verdict only if it still matches the evidence.
export async function verdictForAgent(issueKey, d) {
  const collected = await collect(issueKey, { requester: d.requester });
  const stored = await d.verdicts.get(issueKey);
  if (!stored) return { status: 'none', issueKey: collected.issueKey };
  if (stored.hash !== collected.hash || stored.rulesVersion !== RULES_VERSION) return { status: 'stale', issueKey: collected.issueKey };
  return { status: 'current', issueKey: collected.issueKey, verdict: stored.verdict, explanation: stored.explanation };
}
