// Rovo actions. Authorization comes from the invoking user's account (the context argument), never from
// the inputs, which a language model fills in. The user must be able to browse the work item.
import { verdictForAgent } from './core/state';
import { verifyCompletion, KEY } from './core/verifyCompletion';
import { forgeDeps } from './forge/deps';

const accountOf = (payload, context) => context?.accountId || context?.principal?.accountId || null;

// Verifier: reports the stored verdict only when it still matches the evidence.
export const getVerdictAction = async (payload, context) => {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  if (!KEY.test(issueKey)) return 'Please give a work item key, for example PODEMO-5.';
  const accountId = accountOf(payload, context);
  const d = forgeDeps(payload?.context);
  try {
    if (!accountId || !(await d.canBrowse(accountId, issueKey))) return `You do not have access to ${issueKey}, or it does not exist.`;
    const r = await verdictForAgent(issueKey, d);
    if (r.status === 'none') return `No Proof of Done verdict is stored for ${issueKey} yet. Open the Proof of Done panel on the work item to create one.`;
    if (r.status === 'stale') return `The stored verdict for ${issueKey} is out of date because its evidence changed. Open the Proof of Done panel and click Re-check.`;
    const o = r.override ? `\nOverridden by ${r.override.byName || 'a person'} on ${r.override.at.slice(0, 10)} (UTC): ${r.override.reason}` : '';
    const c = r.agentClaim ? `\n${r.agentClaim.line}` : '';
    const accept = /No requirement accepted yet/.test(r.explanation) ? '\nAccept the suggested evidence in the Proof of Done panel first.' : '';
    return `Proof of Done verdict for ${issueKey}:\n${r.explanation}${o}${c}${accept}`;
  } catch (e) {
    return `Could not read ${issueKey}: ${String(e?.message || e)}`;
  }
};

// verify-completion: rebuilds the evidence now and says whether moving to Done would be allowed.
// Also exposed to customers' own Rovo Studio agents through the rovo:mcp module.
export const verifyCompletionAction = async (payload, context) => {
  try {
    const r = await verifyCompletion(payload?.issueKey, accountOf(payload, context), forgeDeps(payload?.context));
    console.log(JSON.stringify({ evt: 'verify_completion', issueKey: r.issueKey || null, status: r.status, verdict: r.verdict || null, doneAllowed: r.doneAllowed ?? null }));
    return r.text;
  } catch (e) {
    return `Proof of Done could not check ${String(payload?.issueKey || 'that item')}: ${String(e?.message || e)}`;
  }
};
