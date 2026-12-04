import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { verdictFor, getPanelState, acceptRequirements, recordCheck, verdictForAgent, requirePermission } from '../src/core/state';
import { collect } from '../src/core/collect';

const fx = JSON.parse(readFileSync(new URL('./fixtures/pod-1.json', import.meta.url), 'utf8'));

// A fake Jira for one issue whose properties can be written, plus in-memory app storage.
function world({ llm = false } = {}) {
  const props = {};
  const verdicts = new Map();
  const comments = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const requester = async (path, init = {}) => {
    const p = String(path);
    if (init.method === 'PUT' && p.startsWith('/rest/api/3/issue/POD-1/properties/')) {
      props[p.split('/').pop()] = JSON.parse(init.body);
      return ok({});
    }
    if (p.startsWith('/rest/api/3/issue/POD-1/comment')) {
      if (init.method === 'POST') { const c = { id: String(1000 + comments.length), author: { accountType: 'app' }, ...JSON.parse(init.body) }; comments.push(c); return ok({ id: c.id }); }
      if (init.method === 'DELETE') { const id = p.split('/').pop(); comments.splice(comments.findIndex((c) => c.id === id), 1); return ok({}); }
      return ok({ startAt: 0, total: comments.length, comments: comments.map((c) => ({ id: c.id, body: c.body, author: c.author })) });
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
    props, verdicts, logs, comments,
    d: {
      requester,
      verdicts: { get: async (k) => verdicts.get(k), set: async (k, v) => verdicts.set(k, v) },
      planForIssue: async () => null,
      displayName: async (id) => ({ 'user-9': 'Grace Hopper' }[id] || null),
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
    const rec = w.props['proof-of-done-checks'].at(-1);
    expect(rec).toMatchObject({ name: 'Load test', result: 'PASS', commentId: w.comments[0].id });
    expect(rec.by).toBeUndefined();
    expect(after.checkRecordedBy[rec.commentId]).toBe('Grace Hopper');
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
    w.props['proof-of-done-requirements'] = { [s.criteria[0].id]: { type: 'noOpenBlocker' } };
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

describe('audit comments: no account IDs stored', () => {
  it('recording a check posts a comment naming the person and stores only its id', async () => {
    const w = world();
    await recordCheck('POD-1', { name: 'Smoke', result: 'PASS' }, 'user-9', w.d);
    expect(JSON.stringify(w.comments[0].body)).toContain('"mention"');
    expect(JSON.stringify(w.comments[0].body)).toContain('Smoke PASS');
    expect(JSON.stringify(w.props)).not.toContain('user-9');
  });

  it('a check stops counting when its audit comment is deleted', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    await acceptRequirements('POD-1', s.suggestions, w.d);
    w.props['proof-of-done-checks'] = fx.checkRecords;
    const before = await recordCheck('POD-1', { name: 'Load test', result: 'PASS' }, 'user-9', w.d);
    expect(before.verdict.results.find((r) => r.text === 'Load test passes').status).toBe('met');
    await w.d.requester(`/rest/api/3/issue/POD-1/comment/${w.comments[0].id}`, { method: 'DELETE' });
    const after = await getPanelState('POD-1', w.d);
    expect(after.uncountedChecks).toBe(before.uncountedChecks + 1);
    expect(after.verdict.results.find((r) => r.text === 'Load test passes').status).not.toBe('met');
    expect(after.verdict.hash).not.toBe(before.verdict.hash);
  });

  it('seeded check records do not count outside the demo project', async () => {
    const w = world();
    w.props['proof-of-done-checks'] = fx.checkRecords;
    const s = await getPanelState('POD-1', w.d);
    expect(s.evidence.checks).toHaveLength(0);
    expect(s.uncountedChecks).toBe(2);
  });

  it('a person cannot make a record count by typing an audit-style comment', async () => {
    const w = world();
    w.comments.push({ id: '9001', author: { accountType: 'atlassian' }, body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Proof of Done check recorded by someone: Load test PASS.' }] }] } });
    w.props['proof-of-done-checks'] = [{ name: 'Load test', result: 'PASS', at: '2026-12-02T00:00:00.000Z', commentId: '9001' }];
    const s = await getPanelState('POD-1', w.d);
    expect(s.evidence.checks).toEqual([]);
    expect(s.uncountedChecks).toBe(1);
  });

  it('a record cannot borrow another record\'s audit comment', async () => {
    const w = world();
    await recordCheck('POD-1', { name: 'Smoke', result: 'FAIL' }, 'user-9', w.d);
    const fail = w.props['proof-of-done-checks'][0];
    // Same comment id, but claiming a PASS for another check.
    w.props['proof-of-done-checks'] = [{ ...fail, name: 'Load test', result: 'PASS' }];
    const s = await getPanelState('POD-1', w.d);
    expect(s.evidence.checks).toEqual([]);
  });

  it('old records with an account ID and no comment do not count', async () => {
    const w = world();
    w.props['proof-of-done-checks'] = [{ name: 'Load test', result: 'PASS', at: '2026-11-28T10:00:00.000Z', by: 'user-1' }];
    const s = await getPanelState('POD-1', w.d);
    expect(s.evidence.checks).toEqual([]);
    expect(s.uncountedChecks).toBe(1);
  });

  it('if the audit comment cannot be posted, nothing is recorded', async () => {
    const w = world();
    const failing = { ...w.d, requester: async (path, init = {}) => (String(path).endsWith('/comment') && init.method === 'POST'
      ? { ok: false, status: 403, json: async () => ({}), text: async () => '' } : w.d.requester(path, init)) };
    await expect(recordCheck('POD-1', { name: 'Smoke', result: 'PASS' }, 'user-9', failing)).rejects.toThrow('Nothing was recorded');
    expect(w.props['proof-of-done-checks']).toBeUndefined();
  });
});

describe('who may change what', () => {
  it('accepting and checks need edit rights; an override needs the right to move the item; errors refuse', async () => {
    const seen = [];
    const has = (ok) => async (acc, key, perm) => { seen.push(perm); return ok; };
    await expect(requirePermission(has(true), 'u1', 'POD-1', 'acceptAll')).resolves.toBeUndefined();
    await expect(requirePermission(has(false), 'u1', 'POD-1', 'recordCheck')).rejects.toThrow('permission to edit this work item');
    await expect(requirePermission(has(false), 'u1', 'POD-1', 'recordOverride')).rejects.toThrow('permission to move this work item');
    await expect(requirePermission(has(true), null, 'POD-1', 'acceptAll')).rejects.toThrow('permission');
    await expect(requirePermission(async () => { throw new Error('Jira 500'); }, 'u1', 'POD-1', 'acceptAll')).rejects.toThrow('permission');
    expect(seen).toEqual(['EDIT_ISSUES', 'EDIT_ISSUES', 'TRANSITION_ISSUES']);
  });
});
