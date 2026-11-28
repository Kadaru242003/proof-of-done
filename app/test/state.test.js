import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { verdictFor, getPanelState, acceptRequirements, recordCheck, verdictForAgent } from '../src/core/state';
import { collect } from '../src/core/collect';

const fx = JSON.parse(readFileSync(new URL('./fixtures/pod-1.json', import.meta.url), 'utf8'));

// A fake Jira for one issue whose properties can be written, plus in-memory app storage.
function world({ llm = false } = {}) {
  const props = {};
  const verdicts = new Map();
  const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const requester = async (path, init = {}) => {
    const p = String(path);
    if (init.method === 'PUT' && p.startsWith('/rest/api/3/issue/POD-1/properties/')) {
      props[p.split('/').pop()] = JSON.parse(init.body);
      return ok({});
    }
    if (p.startsWith('/rest/api/3/issue/POD-1?')) return ok({ ...fx.issue, properties: { ...props } });
    if (p === '/rest/api/3/issue/POD-1/remotelink') return ok(fx.remotelinks);
    if (p.startsWith('/rest/api/3/issue/POD-1/changelog')) return ok({ ...fx.changelog, isLast: true });
    if (p === '/rest/api/3/status') return ok(Object.entries(fx.statusCategories).map(([id, key]) => ({ id, statusCategory: { key } })));
    if (p === '/rest/api/3/search/jql') return ok({ issues: [] });
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
  const logs = [];
  return {
    props, verdicts, logs,
    d: {
      requester,
      verdicts: { get: async (k) => verdicts.get(k), set: async (k, v) => verdicts.set(k, v) },
      planForIssue: async () => null,
      suggestDeps: {
        env: { LLM_ENABLED: llm ? 'true' : 'false' },
        settings: { get: async () => ({}) },
        cache: { get: async () => null, set: async () => {} },
        counter: { get: async () => 0, increment: async () => {} },
        monthly: { get: async () => 0, increment: async () => {} },
        chat: async () => { throw new Error('no live calls in tests'); },
        list: async () => ({ models: [] }),
        log: (l) => logs.push(l), siteId: 's', today: '2026-12-01',
      },
    },
  };
}

describe('panel state', () => {
  it('starts unverified with a suggestion for every criterion and nothing accepted', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    expect(s.verdict.verdict).toBe('unverified');
    expect(Object.keys(s.suggestions)).toHaveLength(3);
    expect(s.suggestMeta.reason).toBe('kill-switch');
    expect(s.accepted).toEqual({});
  });

  it('Accept all writes one property and gives the verdict the rules imply', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    const after = await acceptRequirements('POD-1', s.suggestions, w.d);
    expect(Object.keys(w.props['proof-of-done-requirements'])).toHaveLength(3);
    // POD-1 fixture: docs linked, latest load test FAIL, an open bug blocks it.
    expect(after.verdict.verdict).toBe('contradicted');
    expect(after.suggestions).toEqual({});
  });

  it('rejects invalid shapes and unknown criterion IDs without saving them', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    const id = s.criteria[0].id;
    const r = await acceptRequirements('POD-1', { [id]: { type: 'evil' }, nope: { type: 'noOpenBlocker' } }, w.d);
    expect(r.rejected.sort()).toEqual([id, 'nope'].sort());
    expect(w.props['proof-of-done-requirements']).toEqual({});
  });

  it('stores the verdict and reuses it, word for word, while evidence is unchanged', async () => {
    const w = world();
    const a = await getPanelState('POD-1', w.d);
    const b = await getPanelState('POD-1', w.d);
    expect(b.verdict).toEqual(a.verdict);
    expect(w.verdicts.get('POD-1').computedAt).toBe(a.verdict.computedAt);
  });

  it('recording a PASS after the FAIL turns the load test criterion to met', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    await acceptRequirements('POD-1', s.suggestions, w.d);
    // Seed the fixture's records first, then add a newer PASS.
    w.props['proof-of-done-checks'] = fx.checkRecords;
    const after = await recordCheck('POD-1', { name: 'Load test', result: 'PASS' }, 'user-9', w.d);
    const load = after.verdict.results.find((r) => r.text === 'Load test passes');
    expect(load.status).toBe('met');
    expect(w.props['proof-of-done-checks'].at(-1)).toMatchObject({ name: 'Load test', result: 'PASS', by: 'user-9' });
  });

  it('record check validates its input', async () => {
    const w = world();
    await expect(recordCheck('POD-1', { name: '', result: 'PASS' }, 'u', w.d)).rejects.toThrow('1 to 60');
    await expect(recordCheck('POD-1', { name: 'x', result: 'MAYBE' }, 'u', w.d)).rejects.toThrow('PASS or FAIL');
    await expect(recordCheck('POD-1', { name: 'x', result: 'PASS', link: 'javascript:alert(1)' }, 'u', w.d)).rejects.toThrow('http');
  });
});

describe('Verifier view', () => {
  it('reports none, then current, then stale after the evidence changes', async () => {
    const w = world();
    expect((await verdictForAgent('POD-1', w.d)).status).toBe('none');
    const s = await getPanelState('POD-1', w.d);
    const cur = await verdictForAgent('POD-1', w.d);
    expect(cur).toMatchObject({ status: 'current', verdict: s.verdict.verdict, explanation: s.verdict.explanation });
    w.props['proof-of-done-checks'] = [{ name: 'Load test', result: 'PASS', at: '2026-12-02T00:00:00.000Z', by: 'u' }];
    expect((await verdictForAgent('POD-1', w.d)).status).toBe('stale');
  });
});

describe('verdictFor', () => {
  it('recomputes when the hash changes', async () => {
    const w = world();
    const c = await collect('POD-1', { requester: w.d.requester });
    const first = verdictFor(c, null);
    expect(first.reused).toBe(false);
    expect(verdictFor(c, first.record).reused).toBe(true);
    expect(verdictFor({ ...c, hash: 'other' }, first.record).reused).toBe(false);
  });
});
