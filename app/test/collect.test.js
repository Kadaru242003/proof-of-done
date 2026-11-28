import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { collect } from '../src/core/collect';

const fx = JSON.parse(readFileSync(new URL('./fixtures/pod-1.json', import.meta.url), 'utf8'));

// Serves fixture data the way Jira would, and records every call.
function fakeJira({ splitChangelog = false } = {}) {
  const calls = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });
  const requester = async (path, init) => {
    calls.push({ path, init });
    const p = String(path);
    if (p.startsWith('/rest/api/3/issue/POD-1?')) return ok(fx.issue);
    if (p === '/rest/api/3/issue/POD-1/remotelink') return ok(fx.remotelinks);
    if (p.startsWith('/rest/api/3/issue/POD-1/changelog')) {
      const startAt = Number(new URLSearchParams(p.split('?')[1]).get('startAt'));
      const all = fx.changelog.values;
      if (!splitChangelog) return ok({ ...fx.changelog, isLast: true });
      const page = all.slice(startAt, startAt + 2);
      return ok({ startAt, values: page, isLast: startAt + page.length >= all.length });
    }
    if (p === '/rest/api/3/status') return ok(Object.entries(fx.statusCategories).map(([id, key]) => ({ id, statusCategory: { key } })));
    if (p === '/rest/api/3/search/jql') return ok({ issues: [{ key: 'POD-2', fields: { resolution: null } }, { key: 'POD-10', fields: { resolution: null } }] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { requester, calls };
}

const store = {
  getRequirements: async () => ({}),
  getChecks: async () => fx.checkRecords,
};

describe('collect', () => {
  it('builds the same hash with one changelog page or many', async () => {
    const a = await collect('POD-1', { requester: fakeJira().requester, store });
    const b = await collect('POD-1', { requester: fakeJira({ splitChangelog: true }).requester, store });
    expect(a.evidence.startedAt).toBe('2026-11-28T03:55:14.242-0500');
    expect(b.hash).toBe(a.hash);
  });

  it('asks for linked item resolutions in one search', async () => {
    const { requester, calls } = fakeJira();
    await collect('POD-1', { requester, store });
    const search = calls.filter((c) => c.path === '/rest/api/3/search/jql');
    expect(search).toHaveLength(1);
    expect(JSON.parse(search[0].init.body).jql).toBe('key in ("POD-10","POD-2")');
  });

  it('requests extra fields only when a requirement needs them', async () => {
    const { requester, calls } = fakeJira();
    const withField = { ...store, getRequirements: async () => ({ abc: { type: 'fieldSet', fieldId: 'customfield_10500' } }) };
    const r = await collect('POD-1', { requester, store: withField });
    expect(calls.some((c) => String(c.path).includes('fields=customfield_10500'))).toBe(true);
    expect(r.evidence.fields).toEqual({ customfield_10500: true });
    const plain = fakeJira();
    await collect('POD-1', { requester: plain.requester, store });
    expect(plain.calls.some((c) => String(c.path).includes('customfield_10500'))).toBe(false);
  });

  it('reads requirements and checks from issue properties when no store is given', async () => {
    const { requester } = fakeJira();
    const withProps = async (path, init) => {
      const res = await requester(path, init);
      if (String(path).startsWith('/rest/api/3/issue/POD-1?')) {
        const body = await res.json();
        return { ok: true, status: 200, json: async () => ({ ...body, properties: { 'proof-of-done-checks': fx.checkRecords } }) };
      }
      return res;
    };
    const a = await collect('POD-1', { requester: withProps });
    const b = await collect('POD-1', { requester: fakeJira().requester, store });
    expect(a.evidence.checks).toEqual(b.evidence.checks);
    expect(a.hash).toBe(b.hash);
  });

  it('fails loudly on a Jira error instead of guessing', async () => {
    const requester = async () => ({ ok: false, status: 403, json: async () => ({}) });
    await expect(collect('POD-1', { requester, store })).rejects.toThrow('Jira 403');
  });
});
