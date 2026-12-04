import { describe, it, expect } from 'vitest';
import { suggestRequirements, parseReply, validateRequirement, pickModel, buildPrompt, DAILY_CAP, MONTHLY_CAP, MAX_OUTPUT_TOKENS, outputTokensFor } from '../src/core/llmSuggest';

const criteria = [
  { id: 'c1', text: 'Docs updated' },
  { id: 'c2', text: 'Load test passes' },
  { id: 'c3', text: 'Feels fast' },
];
const reply = (obj, usage = { input_tokens: 120, output_tokens: 40 }) => ({ choices: [{ message: { role: 'assistant', content: typeof obj === 'string' ? obj : JSON.stringify(obj) } }], usage });
const toolReply = (args, finish = 'tool_calls') => ({ choices: [{ finish_reason: finish, message: { role: 'assistant', content: '', tool_calls: [{ id: 't1', type: 'function', index: 0, function: { name: 'set_requirements', arguments: args } }] } }], usage: { input_tokens: 450, output_tokens: 90 } });
const good = { requirements: [
  { id: 'c1', type: 'linkedDoc', titleContains: 'docs' },
  { id: 'c2', type: 'checkRecorded', name: 'Load test' },
  { id: 'c3', type: 'checkRecorded', name: 'Perceived speed review' },
] };

function deps(over = {}) {
  const store = new Map();
  const counts = new Map();
  const months = new Map();
  const logs = [];
  const calls = [];
  return {
    env: { LLM_ENABLED: 'true' },
    settings: { get: async () => ({}) },
    cache: { get: async (k) => store.get(k), set: async (k, v) => { store.set(k, v); } },
    counter: { get: async (d) => counts.get(d) || 0, increment: async (d) => { counts.set(d, (counts.get(d) || 0) + 1); } },
    monthly: { get: async (m) => months.get(m) || 0, increment: async (m) => { months.set(m, (months.get(m) || 0) + 1); } },
    chat: async (p) => { calls.push(p); return reply(good); },
    list: async () => ({ models: [
      { model: 'model-c', status: 'active', class: 'large', pricing: { outputCreditsPerMillionTokens: 20 } },
      { model: 'model-a', status: 'active', class: 'small', pricing: { outputCreditsPerMillionTokens: 5 } },
      { model: 'model-b', status: 'active', class: 'small', pricing: { outputCreditsPerMillionTokens: 10 } },
    ] }),
    log: (l) => logs.push(l),
    siteId: 'site-1',
    today: '2026-12-01',
    _logs: logs, _calls: calls, _counts: counts, _months: months,
    ...over,
  };
}
const run = (d, extra = {}) => suggestRequirements({ summary: 'Search: results under 200 ms', criteria, ...extra }, d);

describe('limits', () => {
  it('kill switch: off unless LLM_ENABLED is "true"; no call, rules used', async () => {
    for (const env of [{}, { LLM_ENABLED: 'false' }, { LLM_ENABLED: '1' }]) {
      const d = deps({ env });
      const r = await run(d);
      expect(r.meta).toMatchObject({ mode: 'rules', reason: 'kill-switch' });
      expect(d._calls).toHaveLength(0);
    }
  });

  it('per-site toggle off: no call, rules used', async () => {
    const d = deps({ settings: { get: async () => ({ llmEnabled: false }) } });
    expect((await run(d)).meta.reason).toBe('site-off');
    expect(d._calls).toHaveLength(0);
  });

  it('cache: the second request makes no call and is not counted', async () => {
    const d = deps();
    await run(d);
    const r = await run(d);
    expect(r.meta).toMatchObject({ mode: 'ai', reason: 'cache' });
    expect(d._calls).toHaveLength(1);
    expect(d._counts.get('2026-12-01')).toBe(1);
  });

  it('cache key changes when criteria text changes', async () => {
    const d = deps();
    await run(d);
    await suggestRequirements({ summary: 'Search: results under 200 ms', criteria: [{ id: 'c1', text: 'Docs updated and reviewed' }] }, d);
    expect(d._calls).toHaveLength(2);
  });

  it(`daily cap: call number ${DAILY_CAP + 1} falls back to rules, no call`, async () => {
    const d = deps();
    d._counts.set('2026-12-01', DAILY_CAP);
    const r = await run(d);
    expect(r.meta).toMatchObject({ mode: 'rules', reason: 'cap' });
    expect(d._calls).toHaveLength(0);
  });

  it(`monthly cap: call number ${MONTHLY_CAP + 1} in a month falls back to rules, even with daily room left`, async () => {
    const d = deps();
    d._months.set('2026-12', MONTHLY_CAP);
    const r = await run(d);
    expect(r.meta).toMatchObject({ mode: 'rules', reason: 'monthly-cap' });
    expect(d._calls).toHaveLength(0);
  });

  it('both counters go up on a call, and the monthly cap resets in a new month', async () => {
    const d = deps();
    d._months.set('2026-11', MONTHLY_CAP);
    expect((await run(d)).meta.reason).toBe('call');
    expect(d._months.get('2026-12')).toBe(1);
    expect(d._counts.get('2026-12-01')).toBe(1);
  });

  it('the cap resets on a new day', async () => {
    const d = deps();
    d._counts.set('2026-11-30', DAILY_CAP);
    expect((await run(d)).meta.reason).toBe('call');
  });

  it('a failed call counts toward the cap and falls back to rules', async () => {
    const d = deps({ chat: async () => { throw new Error('boom'); } });
    const r = await run(d);
    expect(r.meta).toMatchObject({ mode: 'rules', reason: 'error' });
    expect(d._counts.get('2026-12-01')).toBe(1);
  });

  it('calls with temperature 0 and capped output, on the cheapest active model', async () => {
    const d = deps();
    await run(d);
    expect(d._calls[0]).toMatchObject({ model: 'model-a', temperature: 0 });
    expect(d._calls[0].max_completion_tokens).toBeLessThanOrEqual(MAX_OUTPUT_TOKENS);
  });

  it('gives long criteria lists room for every entry, up to the cap', () => {
    expect(outputTokensFor(2)).toBe(290);
    expect(outputTokensFor(10)).toBe(850);
    expect(outputTokensFor(40)).toBe(MAX_OUTPUT_TOKENS);
  });
});

describe('output handling', () => {
  it('valid AI suggestions are labeled ai', async () => {
    const r = await run(deps());
    expect(r.suggestions.c1).toEqual({ type: 'linkedDoc', titleContains: 'docs', source: 'ai' });
  });

  it('malformed reply: every criterion falls back to rules, and nothing is cached', async () => {
    const d = deps({ chat: async (p) => { d._calls.push(p); return reply('not json at all'); } });
    const r = await run(d);
    expect(r.meta).toMatchObject({ mode: 'rules', reason: 'invalid-reply' });
    expect(Object.values(r.suggestions).filter(Boolean).every((s) => s.source === 'rules')).toBe(true);
    await run(d);
    expect(d._calls).toHaveLength(2);
  });

  it('per-criterion fallback: wrong type or missing fields use the rule suggestion for that criterion only', async () => {
    const mixed = { requirements: [
      { id: 'c1', type: 'linkedDoc', titleContains: 'docs' },
      { id: 'c2', type: 'deleteEverything' },
    ] };
    const d = deps({ chat: async () => reply(mixed) });
    const r = await run(d);
    expect(r.suggestions.c1.source).toBe('ai');
    expect(r.suggestions.c2).toEqual({ type: 'checkRecorded', name: 'Load test', source: 'rules' });
    expect(r.suggestions.c3).toBeNull(); // no rule fits "Feels fast": stays "needs a requirement"
  });

  it('strips extra fields and code fences, ignores unknown IDs', () => {
    const text = '```json\n' + JSON.stringify({ requirements: [
      { id: 'c1', type: 'linkedDoc', titleContains: 'Docs', run: 'rm -rf /' },
      { id: 'zzz', type: 'noOpenBlocker' },
    ] }) + '\n```';
    const out = parseReply(text, criteria);
    expect(out.c1).toEqual({ type: 'linkedDoc', titleContains: 'docs' });
    expect(Object.keys(out)).toEqual(['c1', 'c2', 'c3']);
  });

  it('validates every type', () => {
    expect(validateRequirement({ type: 'attachment', namePattern: '**' })).toBeNull();
    expect(validateRequirement({ type: 'attachment', namePattern: '*.pdf' })).toEqual({ type: 'attachment', namePattern: '*.pdf' });
    expect(validateRequirement({ type: 'fieldSet', fieldId: 'summary' })).toBeNull();
    expect(validateRequirement({ type: 'fieldSet', fieldId: 'customfield_10500' })).toEqual({ type: 'fieldSet', fieldId: 'customfield_10500' });
    expect(validateRequirement({ type: 'linkedDoc', titleContains: 'a' })).toBeNull();
    expect(validateRequirement({ type: 'fieldSet', fieldId: 'bad id!' })).toBeNull();
    expect(validateRequirement({ type: 'linkedDoc', titleContains: '' })).toBeNull();
    expect(validateRequirement({ type: 'noOpenBlocker', extra: 1 })).toEqual({ type: 'noOpenBlocker' });
    expect(validateRequirement({ type: 'checkRecorded', name: 'x'.repeat(61) })).toBeNull();
  });

  it('accepts content given as text parts', async () => {
    const d = deps({ chat: async () => ({ choices: [{ message: { content: [{ type: 'text', text: JSON.stringify(good) }] } }] }) });
    expect((await run(d)).suggestions.c2.source).toBe('ai');
  });
});

describe('structured tool output', () => {
  it('asks for the set_requirements tool and reads its arguments (object form)', async () => {
    const d = deps({ chat: async (p) => { d._calls.push(p); return toolReply(good); } });
    const r = await run(d);
    expect(d._calls[0].tool_choice).toEqual({ type: 'function', function: { name: 'set_requirements' } });
    expect(d._calls[0].tools[0].function.name).toBe('set_requirements');
    expect(r.suggestions.c2).toEqual({ type: 'checkRecorded', name: 'Load test', source: 'ai' });
  });

  it('reads tool arguments given as a JSON string', async () => {
    const r = await run(deps({ chat: async () => toolReply(JSON.stringify(good)) }));
    expect(r.suggestions.c1.source).toBe('ai');
  });

  it('a cut-off reply (the bug seen live: 400 tokens, valid 0) falls back to rules and is logged as such', async () => {
    const d = deps({ chat: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{"requirements":[{"id":"c1","type":"linkedD' } }], usage: { input_tokens: 453, output_tokens: 400 } }) });
    const r = await run(d);
    expect(r.meta.reason).toBe('invalid-reply');
    expect(d._logs[0]).toMatchObject({ mode: 'rules', finish: 'length', valid: 0, outTokens: 400 });
  });

  it('type "none" from the model means no suggestion for that criterion (rules then apply)', async () => {
    const r = await run(deps({ chat: async () => toolReply({ requirements: [{ id: 'c3', type: 'none' }] }) }));
    expect(r.suggestions.c3).toBeNull();
  });
});

describe('link types (the live "QA" mismatch)', () => {
  it('rejects a made-up link type and falls back to the rule for that criterion', async () => {
    const crit = [{ id: 'q', text: 'QA task done' }];
    const d = deps({ linkTypes: async () => ['Relates', 'Blocks'], chat: async () => toolReply({ requirements: [{ id: 'q', type: 'linkedIssueResolved', linkType: 'QA' }] }) });
    const r = await suggestRequirements({ summary: 's', criteria: crit }, d);
    expect(r.suggestions.q).toEqual({ type: 'linkedIssueResolved', linkType: 'Relates', source: 'rules' });
  });

  it('accepts a real link type in any case and returns the site spelling', () => {
    expect(validateRequirement({ type: 'linkedIssueResolved', linkType: 'relates' }, ['Relates'])).toEqual({ type: 'linkedIssueResolved', linkType: 'Relates' });
  });
});

describe('privacy and logging', () => {
  it('sends only the summary and criterion texts (plus the site link type names in the system message)', () => {
    const msgs = buildPrompt('Search: results under 200 ms', criteria, ['Relates', 'Blocks']);
    expect(msgs[0].content).toContain('Link types on this site: Relates, Blocks');
    expect(msgs[1].content).toBe('Work item: Search: results under 200 ms\nCriteria:\nc1: Docs updated\nc2: Load test passes\nc3: Feels fast');
  });

  it('log lines carry site, tokens, cache state and cap state, never work item text', async () => {
    const d = deps();
    await run(d);
    await run(d);
    expect(d._logs[0]).toMatchObject({ evt: 'llm', site: 'site-1', cached: false, inTokens: 120, outTokens: 40, capUsed: 1, cap: DAILY_CAP });
    expect(d._logs[1]).toMatchObject({ evt: 'llm', cached: true });
    const all = JSON.stringify(d._logs);
    for (const c of criteria) expect(all).not.toContain(c.text);
    expect(all).not.toContain('Search: results');
  });
});

describe('plan pin (3a)', () => {
  const plan = {
    c1: { type: 'linkedDoc', titleContains: 'docs', source: 'rules' },
    c2: { type: 'checkRecorded', name: 'Load test', source: 'rules' },
  };

  it('seeded item: AI that matches the plan stays "ai"; a mismatch becomes the plan, labeled rules, and is logged', async () => {
    const off = { requirements: [
      { id: 'c1', type: 'linkedDoc', titleContains: 'documentation' },
      { id: 'c2', type: 'checkRecorded', name: 'Load test' },
    ] };
    const d = deps({ chat: async () => reply(off) });
    const r = await run(d, { plan });
    expect(r.suggestions.c2).toEqual({ type: 'checkRecorded', name: 'Load test', source: 'ai' });
    expect(r.suggestions.c1).toEqual({ type: 'linkedDoc', titleContains: 'docs', source: 'rules' });
    expect(r.meta.mismatches).toBe(1);
    const mm = d._logs.find((l) => l.evt === 'seed_mismatch');
    expect(mm.details).toEqual([{ ai: { type: 'linkedDoc', titleContains: 'documentation', source: 'ai' }, planned: plan.c1 }]);
  });

  it('kill switch off on a seeded item: every label says rules, never AI', async () => {
    const r = await run(deps({ env: {} }), { plan });
    expect(Object.values(r.suggestions).filter(Boolean).every((s) => s.source === 'rules')).toBe(true);
  });

  it('guardrail 1: without a plan, the raw AI suggestion is returned even when it differs from the rules', async () => {
    const off = { requirements: [{ id: 'c1', type: 'linkedDoc', titleContains: 'documentation' }] };
    const r = await run(deps({ chat: async () => reply(off) }));
    expect(r.suggestions.c1).toEqual({ type: 'linkedDoc', titleContains: 'documentation', source: 'ai' });
    expect(r.meta.mismatches).toBe(0);
  });
});

describe('pickModel', () => {
  it('has no model when the list is empty, so rules are used', () => {
    expect(pickModel({ models: [] })).toBeNull();
  });
});
