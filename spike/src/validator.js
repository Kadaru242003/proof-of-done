// C2 + C2b: Done gate. Reads the stored verdict, rebuilds the Jira-side hash, never makes up a verdict.
import { kvs } from '@forge/kvs';
import { buildSnapshot } from './snapshot';

export const validate = async (args) => {
  const started = Date.now();
  const issueKey = args?.issue?.key;
  let result = { result: false, errorMessage: 'Proof of Done: could not check this work item.' };
  try {
    const stored = await kvs.get(`verdict:${issueKey}`);
    if (!stored) {
      result = { result: false, errorMessage: 'Proof of Done: no verdict yet. Open the Proof of Done panel and run the check.' };
    } else {
      const { hash } = await buildSnapshot(issueKey);
      if (hash !== stored.hash) {
        result = { result: false, errorMessage: 'Proof of Done: verdict is out of date because the evidence changed. Click Re-check in the panel.' };
      } else if (stored.status === 'PASS' || stored.override) {
        result = { result: true };
      } else {
        result = { result: false, errorMessage: `Proof of Done: blocked. ${stored.reason || 'Evidence does not support Done.'} A human can override with a written reason.` };
      }
    }
  } catch (e) {
    console.error(JSON.stringify({ evt: 'gate_error', issueKey, message: String(e) }));
  }
  console.log(JSON.stringify({ evt: 'gate', issueKey, allowed: result.result, ms: Date.now() - started }));
  return result;
};
