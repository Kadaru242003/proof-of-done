// Plan pinning for seeded demo items only (spec 2, section 3a).
// For an item listed in the PODEMO seed plan, each AI suggestion is kept only if it equals the planned
// requirement; otherwise the planned requirement is used and labeled as a rule suggestion.
// For every other issue, AI suggestions pass through untouched.
import { canonical } from './canonical';

const strip = (r) => {
  if (!r) return null;
  const { source, ...rest } = r;
  return rest;
};
const same = (a, b) => canonical(strip(a)) === canonical(strip(b));

// plan: { [criterionId]: requirement } for this issue, or null when the issue is not a seeded item.
export function applyPin(aiSuggestions, plan) {
  if (!plan) return { suggestions: aiSuggestions, mismatches: [] };
  const suggestions = {};
  const mismatches = [];
  for (const [id, ai] of Object.entries(aiSuggestions)) {
    const planned = plan[id];
    if (!planned) { suggestions[id] = ai; continue; }
    // A match keeps its real origin: AI only if it really came from the AI, rules otherwise.
    if (same(ai, planned)) { suggestions[id] = { ...strip(ai), source: ai?.source === 'ai' ? 'ai' : 'rules' }; continue; }
    suggestions[id] = { ...strip(planned), source: 'rules' };
    mismatches.push(id);
  }
  return { suggestions, mismatches };
}
