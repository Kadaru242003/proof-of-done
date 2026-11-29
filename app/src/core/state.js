// Panel state and edits, with all side effects injected. Used by the resolver and the Verifier action.
import { collect, PROP_REQUIREMENTS, PROP_CHECKS, PROP_OVERRIDE } from './collect';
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
export function overrideStatus(collected) {
  const o = collected.override;
  return o ? { by: o.by, byName: o.byName || null, at: o.at, reason: o.reason, verdictAtTime: o.verdictAtTime || null, valid: o.hash === collected.hash } : null;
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
    override: overrideStatus(collected),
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
  const byName = d.displayName ? await d.displayName(accountId).catch(() => null) : null;
  const value = { by: accountId, byName, at: new Date().toISOString(), reason: text, hash: collected.hash, verdictAtTime: record.verdict };
  await putProperty(d, issueKey, PROP_OVERRIDE, value);
  const comment = {
    body: {
      type: 'doc', version: 1,
      content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Proof of Done override by ' },
        { type: 'mention', attrs: { id: accountId } },
        { type: 'text', text: ` (verdict was ${record.verdict}). Reason: ${text}` },
      ] }],
    },
  };
  const res = await d.requester(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(comment),
  });
  if (!res.ok) throw new Error(`Override saved, but the audit comment failed (Jira ${res.status}).`);
  return getPanelState(issueKey, d);
}

// For the Verifier: the stored verdict only if it still matches the evidence.
export async function verdictForAgent(issueKey, d) {
  const collected = await collect(issueKey, { requester: d.requester });
  const stored = await d.verdicts.get(issueKey);
  if (!stored) return { status: 'none', issueKey: collected.issueKey };
  if (stored.hash !== collected.hash || stored.rulesVersion !== RULES_VERSION) return { status: 'stale', issueKey: collected.issueKey };
  const o = overrideStatus(collected);
  return { status: 'current', issueKey: collected.issueKey, verdict: stored.verdict, explanation: stored.explanation, override: o && o.valid ? o : null };
}
