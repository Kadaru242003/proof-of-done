// Rule-based suggester: proposes an evidence requirement for a criterion from its wording.
// Used when the LLM is off, capped, or unavailable. A human still accepts every suggestion.
// Returns null when no rule fits: the criterion then shows "needs a requirement".

// One short word, the same convention the AI prompt uses ("docs", "runbook", "spec").
const DOC_WORDS = ['runbook', 'spec', 'docs', 'documentation', 'doc', 'guide', 'readme'];
const CHECK_WORDS = /\b(tests?|review|sign-?off|signed off|check|qa|audit|scan|benchmark)\b/i;
const TRAILING_VERB = /\s+(passes|pass|passed|is green|signed off|complete|completed|done|recorded|approved)$/i;

function docKeyword(lower) {
  for (const w of DOC_WORDS) {
    if (new RegExp(`\\b${w}\\b`).test(lower)) return w === 'documentation' || w === 'doc' ? 'docs' : w;
  }
  return null;
}

export function suggestRequirement(text) {
  const t = String(text || '').trim();
  const lower = t.toLowerCase();
  if (!t) return null;

  if (/\bblock(er|ers|ing)?\b/.test(lower)) {
    return { type: 'noOpenBlocker', source: 'rules' };
  }
  if (/\b(task|ticket|story)\b/.test(lower) && /\b(done|closed|resolved|complete|completed)\b/.test(lower)) {
    return { type: 'linkedIssueResolved', linkType: 'Relates', source: 'rules' };
  }
  const doc = docKeyword(lower);
  if (doc && !CHECK_WORDS.test(lower)) {
    return { type: 'linkedDoc', titleContains: doc, source: 'rules' };
  }
  if (CHECK_WORDS.test(lower)) {
    const name = t.replace(TRAILING_VERB, '').replace(/\s+/g, ' ').trim();
    return { type: 'checkRecorded', name, source: 'rules' };
  }
  if (doc) return { type: 'linkedDoc', titleContains: doc, source: 'rules' };
  return null;
}

export function suggestAll(criteria) {
  const out = {};
  for (const c of criteria) out[c.id] = suggestRequirement(c.text);
  return out;
}
