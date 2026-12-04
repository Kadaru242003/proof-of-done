import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { verifyCompletion } from '../src/core/verifyCompletion';
import { getPanelState, acceptRequirements, recordOverride } from '../src/core/state';

const fx = JSON.parse(readFileSync(new URL('./fixtures/pod-1.json', import.meta.url), 'utf8'));

function world({ browsers = ['acc-1'] } = {}) {
  const props = {};
  const verdicts = new Map();
  const comments = [];
  const writes = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const requester = async (path, init = {}) => {
    const p = String(path);
    if (init.method && init.method !== 'GET' && p !== '/rest/api/3/search/jql') writes.push(p); // search is a read sent as POST
    if (init.method === 'PUT' && p.startsWith('/rest/api/3/issue/POD-1/properties/')) { props[p.split('/').pop()] = JSON.parse(init.body); return ok({}); }
    if (p.startsWith('/rest/api/3/issue/POD-1/comment')) {
      if (init.method === 'POST') { const c = { id: String(1000 + comments.length), author: { accountType: 'app' }, ...JSON.parse(init.body) }; comments.push(c); return ok({ id: c.id }); }
      return ok({ startAt: 0, total: comments.length, comments });
    }
    if (p.startsWith('/rest/api/3/issue/POD-1?')) return ok({ ...fx.issue, properties: { ...props } });
    if (p === '/rest/api/3/issue/POD-1/remotelink') return ok(fx.remotelinks);
    if (p.startsWith('/rest/api/3/issue/POD-1/changelog')) return ok({ ...fx.changelog, isLast: true });
    if (p === '/rest/api/3/status') return ok(Object.entries(fx.statusCategories).map(([id, key]) => ({ id, statusCategory: { key } })));
    if (p === '/rest/api/3/search/jql') return ok({ issues: [] });
    if (p === '/rest/api/3/serverInfo') return ok({ baseUrl: 'https://site.atlassian.net' });
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
  const d = {
    requester,
    verdicts: { get: async (k) => verdicts.get(k), set: async (k, v) => verdicts.set(k, v) },
    planForIssue: async () => null,
    displayName: async () => 'Ada Admin',
    canBrowse: async (accountId, key) => key === 'POD-1' && browsers.includes(accountId),
    suggestDeps: {
      env: { LLM_ENABLED: 'false' }, settings: { get: async () => ({}) },
      cache: { get: async () => null, set: async () => {} },
      counter: { get: async () => 0, increment: async () => {} }, monthly: { get: async () => 0, increment: async () => {} },
      chat: async () => { throw new Error('no live calls'); }, list: async () => ({ models: [] }), log: () => {}, siteId: 's', today: '2026-12-01',
    },
  };
  return { d, props, writes };
}

async function accepted(w) {
  const s = await getPanelState('POD-1', w.d);
  return acceptRequirements('POD-1', s.suggestions, w.d);
}

describe('verify-completion', () => {
  it('tells people to accept the suggested evidence when nothing is accepted yet', async () => {
    const w = world();
    const r = await verifyCompletion('POD-1', 'acc-1', w.d);
    expect(r.text).toContain('Accept the suggested evidence in the Proof of Done panel first.');
  });

  it('refuses people who cannot browse the item, and never trusts the input for that', async () => {
    const w = world({ browsers: ['acc-1'] });
    expect((await verifyCompletion('POD-1', 'acc-2', w.d)).status).toBe('no-access');
    expect((await verifyCompletion('POD-1', null, w.d)).status).toBe('no-user');
    expect((await verifyCompletion('POD-99', 'acc-1', w.d)).status).toBe('no-access');
    expect((await verifyCompletion('not a key', 'acc-1', w.d)).status).toBe('bad-key');
  });

  it('says what is and is not backed by evidence, and that Done would be blocked', async () => {
    const w = world();
    await accepted(w);
    const r = await verifyCompletion('pod-1', 'acc-1', w.d);
    expect(r).toMatchObject({ status: 'checked', issueKey: 'POD-1', doneAllowed: false });
    expect(r.missing.length).toBeGreaterThan(0);
    expect(r.text).toMatch(/^Proof of Done check for POD-1 \(evidence [0-9a-f]{8}\):/);
    expect(r.text).toContain('Moving to Done: blocked.');
    expect(r.text).toContain('Not backed by evidence:');
  });

  it('matches the gate exactly: an override makes Done allowed and is named', async () => {
    const w = world();
    await accepted(w);
    await recordOverride('POD-1', { reason: 'Customer accepted the risk in writing' }, 'acc-1', w.d);
    const r = await verifyCompletion('POD-1', 'acc-1', w.d);
    expect(r.doneAllowed).toBe(true);
    expect(r.gateReason).toBe('override');
    expect(r.text).toContain('Overridden by Ada Admin');
  });

  it('does not change the work item', async () => {
    const w = world();
    await accepted(w);
    const before = w.writes.length;
    await verifyCompletion('POD-1', 'acc-1', w.d);
    expect(w.writes.length).toBe(before);
  });

  it('gives the same words for the same evidence', async () => {
    const w = world();
    await accepted(w);
    const a = await verifyCompletion('POD-1', 'acc-1', w.d);
    const b = await verifyCompletion('POD-1', 'acc-1', w.d);
    expect(b.text).toBe(a.text);
  });
});
