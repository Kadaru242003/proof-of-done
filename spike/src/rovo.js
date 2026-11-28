// C5: action the Verifier agent calls. Read-only, reports exactly what is stored.
import { kvs } from '@forge/kvs';

export const getVerdictAction = async (payload) => {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  if (!issueKey) return 'No work item key was given.';
  const stored = await kvs.get(`verdict:${issueKey}`);
  console.log(JSON.stringify({ evt: 'rovo_action', issueKey, found: Boolean(stored) }));
  if (!stored) return `No Proof of Done verdict is stored for ${issueKey}.`;
  return JSON.stringify({
    issueKey,
    status: stored.status,
    reason: stored.reason || null,
    override: stored.override || null,
    evidenceHash: stored.hash.slice(0, 12),
    computedAt: stored.computedAt,
  });
};
