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

// An agent's claim next to what the evidence shows. Display only: it never changes a verdict.
export function claimSummary(collected, record) {
  const c = collected.agentClaim;
  if (!c) return null;
  const total = (record.results || []).length;
  const met = (record.results || []).filter((r) => r.status === 'met').length;
  const backed = record.verdict === 'verified';
  return {
    at: c.at, text: c.text, met, total, backed,
    line: backed
      ? `An agent said this is done, and the evidence backs it: ${met} of ${total} criteria.`
      : `An agent said this is done, but the evidence does not back it: ${met} of ${total} criteria.`,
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
    agentClaim: claimSummary(collected, record),
    // No criteria section but accepted requirements: the section was removed after evidence was set up.
    criteriaRemoved: !collected.criteria.length && Object.keys(collected.requirements || {}).length > 0,
    criteriaHint: Boolean(collected.criteriaHint),
  };
}

function putProperty(d, issueKey, prop, value) {
  return d.requester(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/properties/${prop}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(value),
  }).then((res) => { if (!res.ok) throw new Error(`Jira ${res.status} saving ${prop}`); });
}

// Who may change what: accepting evidence and recording checks need edit rights on the work item; an override
// releases the Done gate, so it needs the right to move the work item. Asked as the app, about this person.
export const PERMISSIONS = { acceptAll: 'EDIT_ISSUES', recordCheck: 'EDIT_ISSUES', recordOverride: 'TRANSITION_ISSUES' };
const PERMISSION_WORDS = { EDIT_ISSUES: 'edit this work item', TRANSITION_ISSUES: 'move this work item' };
export async function requirePermission(hasPermission, accountId, issueKey, action) {
  const permission = PERMISSIONS[action];
  if (!permission) throw new Error('Unknown action.');
  let ok = false;
  try { ok = Boolean(accountId) && Boolean(await hasPermission(accountId, issueKey, permission)); } catch { ok = false; }
  if (!ok) throw new Error(`You need permission to ${PERMISSION_WORDS[permission]} to do this.`);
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
  const commentId = await postAudit(d, issueKey, accountId, 'Proof of Done override by ', ` (verdict was ${record.verdict}, evidence ${collected.hash.slice(0, 8)}). Reason: ${text}`);
  // No account ID is stored: the name comes from the audit comment, read live.
  await putProperty(d, issueKey, PROP_OVERRIDE, { at: new Date().toISOString(), reason: text, hash: collected.hash, verdictAtTime: record.verdict, commentId });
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
  return { status: 'current', issueKey: collected.issueKey, verdict: stored.verdict, explanation: stored.explanation, override, agentClaim: claimSummary(collected, stored) };
}
