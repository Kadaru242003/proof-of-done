// The Done gate's decision. Deterministic: rules only, no AI. Same verdict the panel shows.
import { freshVerdict, overrideStatus } from './state';

export const OVERRIDE_HINT = 'A person can override with a written reason in the Proof of Done panel.';
export const ERROR_MESSAGE = 'Proof of Done could not check this item. Try again, or remove the gate on the setup page.';

// The verdict line plus the first problem, e.g. "Contradicted: evidence says this is not done. QA passes: FAIL recorded ..."
const summaryOf = (text) => {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines.slice(0, 2).join(' ') : 'Not verified.';
};

/** d: { requester, verdicts: { get, set } } */
export async function gateDecision(issueKey, d) {
  const started = Date.now();
  try {
    const { collected, record } = await freshVerdict(issueKey, d);
    const o = overrideStatus(collected);
    const base = { issueKey, verdict: record.verdict, ms: Date.now() - started };
    if (record.verdict === 'verified') return { ...base, allow: true, reason: 'verified' };
    if (o?.valid) return { ...base, allow: true, reason: 'override' };
    const lead = record.verdict === 'no-criteria' ? 'No acceptance criteria found in the description.' : summaryOf(record.explanation);
    const stale = o && !o.valid ? ' The earlier override no longer applies because the evidence changed.' : '';
    return { ...base, allow: false, reason: o ? 'override-stale' : record.verdict, message: `Proof of Done: ${lead}${stale} ${OVERRIDE_HINT}` };
  } catch (e) {
    return { issueKey, allow: false, reason: 'error', error: String(e?.message || e), message: ERROR_MESSAGE, ms: Date.now() - started };
  }
}
