// AI suggester with every approved limit. All side effects are injected, so tests use mocks only.
// Order of checks: kill switch, per-site toggle, cache, daily cap, call. Any miss falls back to rules.
// What is sent: the work item summary and the criterion texts. Nothing else.
import { hashOf } from './canonical';
import { suggestAll } from './suggest';
import { applyPin } from './pin';

export const PROMPT_VERSION = 'p4'; // p4: attachment patterns are simple wildcards, not regular expressions
export const DAILY_CAP = 30;
export const MONTHLY_CAP = 200;
export const MAX_OUTPUT_TOKENS = 1200;
// Room for one short entry per criterion, so long lists are not cut off. Never above MAX_OUTPUT_TOKENS.
export const outputTokensFor = (n) => Math.min(MAX_OUTPUT_TOKENS, 150 + 70 * Math.max(1, n));

const TYPES = ['linkedDoc', 'checkRecorded', 'noOpenBlocker', 'linkedIssueResolved', 'fieldSet', 'attachment'];

const SYSTEM = [
  'You map Jira acceptance criteria to evidence requirements. Reply with JSON only, no prose.',
  'Allowed requirement types and their fields:',
  '- linkedDoc { titleContains }: a linked document whose title contains this text. Use one short lowercase word from the criterion, such as "docs", "runbook" or "spec".',
  '- checkRecorded { name }: a recorded PASS for a named check. name is the criterion text without a trailing verb such as "passes" or "signed off".',
  '- noOpenBlocker {}: nothing open blocks the work item.',
  '- linkedIssueResolved { linkType }: a linked work item of this link type is done. linkType must be one of the link types listed below. Use "Relates" unless the criterion names another listed type.',
  '- fieldSet { fieldId }: a Jira field has a value.',
  '- attachment { namePattern }: an attachment name matches this pattern, where * stands for any text, such as "*.pdf" or "screenshot*".',
  'Call the set_requirements tool once, with exactly one entry per criterion id. If no type fits, use type "none".',
  'Do not write any other text.',
].join('\n');

// Structured output: the model fills this schema instead of writing free text, so replies stay short.
export const TOOL = {
  type: 'function',
  function: {
    name: 'set_requirements',
    description: 'Set one evidence requirement for each acceptance criterion.',
    parameters: {
      type: 'object',
      properties: {
        requirements: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              type: { type: 'string', enum: [...TYPES, 'none'] },
              titleContains: { type: 'string' },
              name: { type: 'string' },
              linkType: { type: 'string' },
              fieldId: { type: 'string' },
              namePattern: { type: 'string' },
            },
            required: ['id', 'type'],
          },
        },
      },
      required: ['requirements'],
    },
  },
};

export const DEFAULT_LINK_TYPES = ['Relates', 'Blocks', 'Duplicate', 'Cloners'];

export function buildPrompt(summary, criteria, linkTypes = DEFAULT_LINK_TYPES) {
  const lines = criteria.map((c) => `${c.id}: ${c.text}`).join('\n');
  return [
    { role: 'system', content: `${SYSTEM}\nLink types on this site: ${linkTypes.join(', ')}` },
    { role: 'user', content: `Work item: ${summary || '(no summary)'}\nCriteria:\n${lines}` },
  ];
}

export const ALWAYS_SET_FIELDS = new Set(['summary', 'status', 'issuetype', 'project', 'reporter', 'creator', 'created', 'updated', 'priority', 'key', 'id', 'statuscategorychangedate', 'lastviewed', 'watches', 'votes', 'workratio', 'issuekey', 'statuscategory']);
const short = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;

// Returns a clean requirement (only the allowed fields) or null.
// linkTypes: the site's real link type names. A made-up link type could never be met, so it is rejected.
export function validateRequirement(r, linkTypes = null) {
  if (!r || !TYPES.includes(r.type)) return null;
  switch (r.type) {
    // At least 3 characters: a one-letter title match would be met by almost any document.
    case 'linkedDoc': return short(r.titleContains, 60) && r.titleContains.trim().length >= 3 ? { type: r.type, titleContains: r.titleContains.trim().toLowerCase() } : null;
    case 'checkRecorded': return short(r.name, 60) ? { type: r.type, name: r.name.trim() } : null;
    case 'noOpenBlocker': return { type: r.type };
    case 'linkedIssueResolved': {
      if (!short(r.linkType, 40)) return null;
      const name = r.linkType.trim();
      if (linkTypes && !linkTypes.some((t) => t.toLowerCase() === name.toLowerCase())) return null;
      const canonical = linkTypes ? linkTypes.find((t) => t.toLowerCase() === name.toLowerCase()) : name;
      return { type: r.type, linkType: canonical };
    }
    // Fields every work item always has would be met without any evidence, so they are not allowed.
    case 'fieldSet': return typeof r.fieldId === 'string' && /^[A-Za-z0-9_]{1,60}$/.test(r.fieldId) && !ALWAYS_SET_FIELDS.has(r.fieldId.toLowerCase()) ? { type: r.type, fieldId: r.fieldId } : null;
    case 'attachment': {
      if (!short(r.namePattern, 60)) return null;
      const p = r.namePattern.trim();
      // A pattern that is only wildcards matches every attachment, so it proves nothing.
      if (!p.replace(/[*?]/g, '').length) return null;
      return { type: r.type, namePattern: p };
    }
    default: return null;
  }
}

function textOf(response) {
  const message = response?.choices?.[0]?.message;
  // Preferred: the structured tool call.
  const call = (message?.tool_calls || []).find((c) => c?.function?.name === 'set_requirements');
  if (call) {
    const args = call.function.arguments;
    return typeof args === 'string' ? args : JSON.stringify(args || {});
  }
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => p?.text || '').join('');
  return '';
}

// Parses the model reply into { [criterionId]: requirement | null }. Unknown IDs are ignored.
export function parseReply(text, criteria, linkTypes = null) {
  const out = Object.fromEntries(criteria.map((c) => [c.id, null]));
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed;
  try { parsed = JSON.parse(cleaned); } catch { return out; }
  for (const r of Array.isArray(parsed?.requirements) ? parsed.requirements : []) {
    if (r && typeof r.id === 'string' && r.id in out && out[r.id] === null) out[r.id] = validateRequirement(r, linkTypes);
  }
  return out;
}

// The cheapest active model in Atlassian's list for this app. Null if the list has none, and then the
// rule-based suggester is used.
export function pickModel(list) {
  const active = (list?.models || []).filter((m) => m.status === 'active' && m.model);
  if (!active.length) return null;
  active.sort((a, b) => (a.pricing?.outputCreditsPerMillionTokens ?? 1e9) - (b.pricing?.outputCreditsPerMillionTokens ?? 1e9) || a.model.localeCompare(b.model));
  return active[0].model;
}

const withSource = (map, source) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v ? { ...v, source } : null]));

/**
 * deps:
 *   env          { LLM_ENABLED }               global kill switch (off unless "true")
 *   settings     { get(): Promise<{ llmEnabled?: boolean }> }   per-site toggle (on unless false)
 *   cache        { get(key), set(key, value) }
 *   counter      { get(day), increment(day) }  calls made today on this site
 *   monthly      { get(month), increment(month) }  calls made this month on this site ('YYYY-MM')
 *   chat(prompt), list()                       Forge LLMs
 *   linkTypes()                                the site's issue link type names (optional)
 *   log(object)                                one line per decision, never work item text
 *   siteId, today ('YYYY-MM-DD')
 * plan: planned requirements for a seeded PODEMO item, or null for every other issue.
 */
export async function suggestRequirements({ summary, criteria, plan = null }, deps) {
  const rules = withSource(suggestAll(criteria), 'rules');
  const finish = (suggestions, meta) => {
    const pinned = applyPin(suggestions, plan);
    if (pinned.mismatches.length) {
      // Seeded demo items only (a plan exists only for them), so the details are our own demo text, never customer data.
      const details = pinned.mismatches.map((id) => ({ ai: suggestions[id] || null, planned: plan[id] }));
      deps.log({ evt: 'seed_mismatch', site: deps.siteId, criteria: pinned.mismatches.length, details });
    }
    return { suggestions: pinned.suggestions, meta: { ...meta, mismatches: pinned.mismatches.length } };
  };
  const fallback = (reason, extra = {}) => {
    deps.log({ evt: 'llm', site: deps.siteId, mode: 'rules', reason, ...extra });
    return finish(rules, { mode: 'rules', reason });
  };

  if (!criteria.length) return { suggestions: {}, meta: { mode: 'none', reason: 'no-criteria', mismatches: 0 } };
  if (String(deps.env?.LLM_ENABLED || '').toLowerCase() !== 'true') return fallback('kill-switch');
  const settings = (await deps.settings.get()) || {};
  if (settings.llmEnabled === false) return fallback('site-off');

  const key = `llm:cache:${hashOf({ v: PROMPT_VERSION, summary: summary || '', criteria: criteria.map((c) => [c.id, c.text]) })}`;
  const cached = await deps.cache.get(key);
  if (cached) {
    deps.log({ evt: 'llm', site: deps.siteId, mode: 'ai', cached: true });
    return finish(mergeWithRules(cached, rules), { mode: 'ai', reason: 'cache' });
  }

  const month = deps.today.slice(0, 7);
  const usedMonth = (await deps.monthly.get(month)) || 0;
  if (usedMonth >= MONTHLY_CAP) return fallback('monthly-cap', { monthUsed: usedMonth, monthCap: MONTHLY_CAP });
  const used = (await deps.counter.get(deps.today)) || 0;
  if (used >= DAILY_CAP) return fallback('cap', { capUsed: used, cap: DAILY_CAP });
  // Count the attempt before calling, so failed calls also count toward both limits.
  await deps.counter.increment(deps.today);
  await deps.monthly.increment(month);

  let response;
  let model = null;
  let linkTypes = DEFAULT_LINK_TYPES;
  try {
    try { model = pickModel(await deps.list()); } catch { model = null; }
    if (!model) throw Object.assign(new Error('No model available'), { name: 'NoModel' });
    try { const lt = deps.linkTypes ? await deps.linkTypes() : null; if (lt?.length) linkTypes = lt; } catch { linkTypes = DEFAULT_LINK_TYPES; }
    response = await deps.chat({
      model, messages: buildPrompt(summary, criteria, linkTypes), temperature: 0, max_completion_tokens: outputTokensFor(criteria.length),
      tools: [TOOL], tool_choice: { type: 'function', function: { name: 'set_requirements' } },
    });
  } catch (e) {
    return fallback('error', { capUsed: used + 1, cap: DAILY_CAP, error: String(e?.name || 'Error') });
  }
  const ai = parseReply(textOf(response), criteria, linkTypes);
  const valid = Object.values(ai).filter(Boolean).length;
  deps.log({
    evt: 'llm', site: deps.siteId, mode: valid ? 'ai' : 'rules', cached: false, model,
    finish: response?.choices?.[0]?.finish_reason || null,
    inTokens: response?.usage?.input_tokens ?? null, outTokens: response?.usage?.output_tokens ?? null,
    capUsed: used + 1, cap: DAILY_CAP, monthUsed: usedMonth + 1, monthCap: MONTHLY_CAP, valid, total: criteria.length,
  });
  if (valid > 0) await deps.cache.set(key, ai);
  return finish(mergeWithRules(ai, rules), { mode: valid ? 'ai' : 'rules', reason: valid ? 'call' : 'invalid-reply' });
}

// Valid AI suggestions win; anything missing or invalid uses the rule suggestion for that criterion.
function mergeWithRules(ai, rules) {
  const out = {};
  for (const id of Object.keys(rules)) out[id] = ai[id] ? { ...ai[id], source: 'ai' } : rules[id];
  return out;
}
