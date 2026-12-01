// The Done gate's decision. Deterministic: rules only, no AI. Same verdict the panel shows.
import { freshVerdict, overrideStatus, claimSummary } from './state';

export const OVERRIDE_HINT = 'A person can override with a written reason in the Proof of Done panel.';
export const CRITERIA_REMOVED = 'Acceptance criteria were removed after evidence was set up. Restore them, or override with a reason.';
export const ERROR_MESSAGE = 'Proof of Done could not check this item. Try again, or remove the gate on the setup page.';

// The verdict line plus the first problem, e.g. "Contradicted: evidence says this is not done. QA passes: FAIL recorded ..."
const summaryOf = (text) => {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines.slice(0, 2).join(' ') : 'Not verified.';
};

/** d: { requester, verdicts: { get, set } }. pre: an already computed { collected, record }, to avoid a second read. */
export async function gateDecision(issueKey, d, pre = null) {
  const started = Date.now();
  try {
    const { collected, record } = pre || await freshVerdict(issueKey, d);
    const o = overrideStatus(collected);
    const base = { issueKey, verdict: record.verdict, ms: Date.now() - started };
    if (record.verdict === 'verified') return { ...base, allow: true, reason: 'verified' };
    if (o?.valid) return { ...base, allow: true, reason: 'override' };
    // Rule: the gate checks only items that have an acceptance criteria section. An item that never had one
    // claims nothing to verify and passes. If the section is gone but requirements were accepted, it was
    // removed after evidence was set up, which must not be a way around the gate.
    if (!collected.criteria.length) {
      if (!Object.keys(collected.requirements || {}).length) return { ...base, allow: true, reason: 'no-criteria' };
      return { ...base, allow: false, reason: 'criteria-removed', message: `Proof of Done: ${CRITERIA_REMOVED}` };
    }
    const claim = claimSummary(collected, record);
    const lead = `${claim ? 'An agent said this is done, but the evidence does not back it. ' : ''}${summaryOf(record.explanation)}`;
    const stale = !o || o.valid ? ''
      : o.whyInvalid === 'audit-comment-missing' ? " The earlier override no longer applies because its audit comment was deleted."
        : ' The earlier override no longer applies because the evidence changed.';
    return { ...base, allow: false, agentClaim: Boolean(claim), reason: o ? 'override-stale' : record.verdict, message: `Proof of Done: ${lead}${stale} ${OVERRIDE_HINT}` };
  } catch (e) {
    return { issueKey, allow: false, reason: 'error', error: String(e?.message || e), message: ERROR_MESSAGE, ms: Date.now() - started };
  }
}
