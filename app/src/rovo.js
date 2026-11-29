// Verifier action: reports the stored verdict only when it still matches the evidence.
import { verdictForAgent } from './core/state';
import { forgeDeps } from './forge/deps';

export const getVerdictAction = async (payload) => {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(issueKey)) return 'Please give a work item key, for example PODEMO-5.';
  try {
    const r = await verdictForAgent(issueKey, forgeDeps(payload?.context));
    if (r.status === 'none') return `No Proof of Done verdict is stored for ${issueKey} yet. Open the Proof of Done panel on the work item to create one.`;
    if (r.status === 'stale') return `The stored verdict for ${issueKey} is out of date because its evidence changed. Open the Proof of Done panel and click Re-check.`;
    const o = r.override ? `\nOverridden by ${r.override.byName || 'a person'} on ${r.override.at.slice(0, 10)} (UTC): ${r.override.reason}` : '';
    return `Proof of Done verdict for ${issueKey}:\n${r.explanation}${o}`;
  } catch (e) {
    return `Could not read ${issueKey}: ${String(e?.message || e)}`;
  }
};
