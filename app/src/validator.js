// Done gate: Jira calls this on transitions where the gate is attached (PODEMO's Done only).
// It never silently allows: any error blocks with a clear message.
import { gateDecision, ERROR_MESSAGE } from './core/gate';
import { asAppRequester, verdictStore } from './forge/adapters';

export const validate = async (args) => {
  const issueKey = String(args?.issue?.key || '');
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(issueKey)) {
    console.log(JSON.stringify({ evt: 'gate_run', issueKey: issueKey || null, allow: false, reason: 'no-key' }));
    return { result: false, errorMessage: ERROR_MESSAGE };
  }
  const r = await gateDecision(issueKey, { requester: asAppRequester, verdicts: verdictStore });
  console.log(JSON.stringify({ evt: 'gate_run', issueKey, allow: r.allow, reason: r.reason, verdict: r.verdict || null, ms: r.ms, error: r.error || undefined }));
  return r.allow ? { result: true } : { result: false, errorMessage: r.message };
};
