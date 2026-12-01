// verify-completion: a reusable check any agent can call before saying a work item is done.
// It rebuilds the evidence now (rules only, no AI), and answers two questions: are the acceptance criteria
// backed by evidence, and would moving the item to Done be allowed. It does not change the work item.
// Authorization comes from the invoking user's account, never from the inputs.
import { freshVerdict, overrideStatus, claimSummary } from './state';
import { gateDecision, OVERRIDE_HINT } from './gate';

export const KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const LABEL = { verified: 'Verified', contradicted: 'Contradicted', unverified: 'Unverified', 'no-criteria': 'No acceptance criteria' };

/**
 * d: { requester, verdicts, displayName(accountId), canBrowse(accountId, issueKey) }
 * Returns { status, text, ...structured fields }. text is what an agent should show as is.
 */
export async function verifyCompletion(rawKey, accountId, d) {
  const issueKey = String(rawKey || '').trim().toUpperCase();
  if (!KEY.test(issueKey)) return { status: 'bad-key', text: 'Please give a work item key, for example PODEMO-5.' };
  if (!accountId) return { status: 'no-user', text: 'Proof of Done can only check work items for a signed-in person.' };
  let allowed = false;
  try { allowed = await d.canBrowse(accountId, issueKey); } catch { allowed = false; }
  if (!allowed) return { status: 'no-access', issueKey, text: `You do not have access to ${issueKey}, or it does not exist.` };

  const pre = await freshVerdict(issueKey, d);
  const { collected, record } = pre;
  const gate = await gateDecision(issueKey, d, pre);
  const o = overrideStatus(collected);
  let overrideName = null;
  if (o?.valid && d.displayName && o.accountId) overrideName = await d.displayName(o.accountId).catch(() => null);

  const results = (record.results || []).map((r) => ({ criterion: r.text, status: r.status, reason: r.reason }));
  const missing = results.filter((r) => r.status !== 'met');
  const met = results.filter((r) => r.status === 'met');
  const evidence = collected.hash.slice(0, 8);

  const lines = [`Proof of Done check for ${issueKey} (evidence ${evidence}):`];
  lines.push(`Verdict: ${LABEL[record.verdict] || record.verdict}. Moving to Done: ${gate.allow ? 'allowed' : 'blocked'}.`);
  if (gate.reason === 'no-criteria') lines.push('This item has no acceptance criteria section, so there is nothing to verify.');
  if (gate.reason === 'criteria-removed') lines.push('Its acceptance criteria were removed after evidence was set up.');
  if (gate.reason === 'error') lines.push('Proof of Done could not check this item right now.');
  const claim = claimSummary(collected, record);
  if (claim) lines.push(`${claim.line} The claim (${String(claim.at || '').slice(0, 10)}, UTC): "${claim.text}"`);
  if (o?.valid) lines.push(`Overridden by ${overrideName || 'a person'} on ${String(o.at).slice(0, 10)} (UTC). Reason: ${o.reason}`);
  if (missing.length) {
    lines.push('Not backed by evidence:');
    for (const r of missing) lines.push(`- ${r.criterion}: ${r.reason}`);
  }
  if (met.length) {
    lines.push('Backed by evidence:');
    for (const r of met) lines.push(`- ${r.criterion}: ${r.reason}`);
  }
  if (missing.some((r) => r.status === 'needs-requirement')) lines.push('Accept the suggested evidence in the Proof of Done panel first.');
  if (!gate.allow && gate.reason !== 'error') lines.push(`To move it to Done, add the missing evidence. ${OVERRIDE_HINT}`);

  return {
    status: 'checked',
    issueKey,
    verdict: record.verdict,
    doneAllowed: Boolean(gate.allow),
    gateReason: gate.reason,
    missing,
    met,
    agentClaim: claim ? { at: claim.at, text: claim.text, backed: claim.backed } : null,
    override: o?.valid ? { by: overrideName, at: o.at, reason: o.reason } : null,
    evidence,
    rulesVersion: record.rulesVersion,
    text: lines.join('\n'),
  };
}
