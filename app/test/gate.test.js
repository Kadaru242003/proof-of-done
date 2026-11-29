import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gateDecision, ERROR_MESSAGE, CRITERIA_REMOVED } from '../src/core/gate';
import { getPanelState, acceptRequirements, recordCheck, recordOverride, verdictForAgent, confirmLinkTitles } from '../src/core/state';
import { remoteLinksOf } from '../src/core/evidence';

const fx = JSON.parse(readFileSync(new URL('./fixtures/pod-1.json', import.meta.url), 'utf8'));

function world() {
  const issue = JSON.parse(JSON.stringify(fx.issue));
  const props = {};
  const verdicts = new Map();
  const comments = [];
  const extraLinks = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  let fail = false;
  const requester = async (path, init = {}) => {
    if (fail) return { ok: false, status: 503, json: async () => ({}), text: async () => '' };
    const p = String(path);
    if (init.method === 'PUT' && p.startsWith('/rest/api/3/issue/POD-1/properties/')) { props[p.split('/').pop()] = JSON.parse(init.body); return ok({}); }
    if (p.startsWith('/rest/api/3/issue/POD-1/comment')) {
      if (init.method === 'POST') { const c = { id: String(1000 + comments.length), ...JSON.parse(init.body) }; comments.push(c); return ok({ id: c.id }); }
      if (init.method === 'DELETE') { const id = p.split('/').pop(); comments.splice(comments.findIndex((c) => c.id === id), 1); return ok({}); }
      return ok({ startAt: 0, total: comments.length, comments: comments.map((c) => ({ id: c.id, body: c.body })) });
    }
    if (p.startsWith('/rest/api/3/issue/POD-1?')) return ok({ ...issue, properties: { ...props } });
    if (p === '/rest/api/3/issue/POD-1/remotelink') return ok([...fx.remotelinks, ...extraLinks]);
    if (p.startsWith('/rest/api/3/issue/POD-1/changelog')) return ok({ ...fx.changelog, isLast: true });
    if (p === '/rest/api/3/status') return ok(Object.entries(fx.statusCategories).map(([id, key]) => ({ id, statusCategory: { key } })));
    if (p === '/rest/api/3/search/jql') return ok({ issues: [] });
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
  const d = {
    requester,
    verdicts: { get: async (k) => verdicts.get(k), set: async (k, v) => verdicts.set(k, v) },
    planForIssue: async () => null,
    displayName: async () => 'Ada Admin',
    suggestDeps: {
      env: { LLM_ENABLED: 'false' }, settings: { get: async () => ({}) },
      cache: { get: async () => null, set: async () => {} },
      counter: { get: async () => 0, increment: async () => {} }, monthly: { get: async () => 0, increment: async () => {} },
      chat: async () => { throw new Error('no live calls'); }, list: async () => ({ models: [] }), log: () => {}, siteId: 's', today: '2026-12-01',
    },
  };
  return { d, props, verdicts, comments, extraLinks, issue, breakJira: () => { fail = true; } };
}

// Accept the rule suggestions, then optionally record a check, to reach a known verdict.
async function accepted(w) {
  const s = await getPanelState('POD-1', w.d);
  return acceptRequirements('POD-1', s.suggestions, w.d);
}

describe('gate', () => {
  it('blocks an unverified item with the verdict line, the first problem and the override hint', async () => {
    const w = world();
    const s = await accepted(w);
    expect(s.verdict.verdict).not.toBe('verified');
    const g = await gateDecision('POD-1', w.d);
    expect(g.allow).toBe(false);
    expect(g.message).toMatch(/^Proof of Done: (Unverified|Contradicted)/);
    expect(g.message).toContain('override with a written reason');
  });

  it('allows when every criterion has evidence', async () => {
    const w = world();
    await accepted(w);
    // Fill every unmet criterion with a requirement the fixture satisfies: a PASS check for each.
    const s = await getPanelState('POD-1', w.d);
    const reqs = Object.fromEntries(s.criteria.map((c, i) => [c.id, { type: 'checkRecorded', name: `C${i}` }]));
    await acceptRequirements('POD-1', reqs, w.d);
    for (let i = 0; i < s.criteria.length; i++) await recordCheck('POD-1', { name: `C${i}`, result: 'PASS' }, 'acc-1', w.d);
    const g = await gateDecision('POD-1', w.d);
    expect(g.verdict).toBe('verified');
    expect(g.allow).toBe(true);
  });

  it('recomputes a stale stored verdict instead of trusting it', async () => {
    const w = world();
    await accepted(w);
    w.verdicts.set('POD-1', { hash: 'old', rulesVersion: 'r1', verdict: 'verified', results: [], explanation: 'Verified: fake.' });
    const g = await gateDecision('POD-1', w.d);
    expect(g.allow).toBe(false);
    expect(w.verdicts.get('POD-1').hash).not.toBe('old');
  });

  it('blocks with a clear message when Jira fails, never allows silently', async () => {
    const w = world();
    w.breakJira();
    const g = await gateDecision('POD-1', w.d);
    expect(g).toMatchObject({ allow: false, reason: 'error', message: ERROR_MESSAGE });
  });
});

describe('override', () => {
  it('needs a reason of at least 10 characters', async () => {
    const w = world();
    await accepted(w);
    await expect(recordOverride('POD-1', { reason: 'too short' }, 'acc-1', w.d)).rejects.toThrow(/at least 10/);
    expect(w.props['proof-of-done-override']).toBeUndefined();
    expect(w.comments).toHaveLength(0);
  });

  it('writes the property and an audit comment, and the gate then allows', async () => {
    const w = world();
    await accepted(w);
    const s = await recordOverride('POD-1', { reason: 'Shipped behind a flag, QA tomorrow' }, 'acc-1', w.d);
    const o = w.props['proof-of-done-override'];
    expect(o).toMatchObject({ reason: 'Shipped behind a flag, QA tomorrow', commentId: w.comments[0].id });
    expect(JSON.stringify(w.props)).not.toContain('acc-1');
    expect(JSON.stringify(w.props)).not.toContain('Ada Admin');
    expect(o.hash).toBe(w.verdicts.get('POD-1').hash);
    expect(s.override).toMatchObject({ valid: true, byName: 'Ada Admin' });
    expect(JSON.stringify(w.comments[0])).toContain('Shipped behind a flag');
    expect(JSON.stringify(w.comments[0])).toContain('"mention"');
    const g = await gateDecision('POD-1', w.d);
    expect(g).toMatchObject({ allow: true, reason: 'override' });
  });

  it('does not change the evidence hash or the verdict', async () => {
    const w = world();
    const before = await accepted(w);
    const after = await recordOverride('POD-1', { reason: 'Customer accepted the risk in writing' }, 'acc-1', w.d);
    expect(after.verdict.hash).toBe(before.verdict.hash);
    expect(after.verdict.verdict).toBe(before.verdict.verdict);
  });

  it('stops applying when evidence changes afterwards, and the gate says so', async () => {
    const w = world();
    await accepted(w);
    await recordOverride('POD-1', { reason: 'Customer accepted the risk in writing' }, 'acc-1', w.d);
    await recordCheck('POD-1', { name: 'Smoke', result: 'FAIL' }, 'acc-2', w.d);
    const s = await getPanelState('POD-1', w.d);
    expect(s.override.valid).toBe(false);
    const g = await gateDecision('POD-1', w.d);
    expect(g.allow).toBe(false);
    expect(g.reason).toBe('override-stale');
    expect(g.message).toContain('no longer applies');
  });

  it('is refused on a verified item', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    const reqs = Object.fromEntries(s.criteria.map((c, i) => [c.id, { type: 'checkRecorded', name: `C${i}` }]));
    await acceptRequirements('POD-1', reqs, w.d);
    for (let i = 0; i < s.criteria.length; i++) await recordCheck('POD-1', { name: `C${i}`, result: 'PASS' }, 'acc-1', w.d);
    await expect(recordOverride('POD-1', { reason: 'No reason needed here' }, 'acc-1', w.d)).rejects.toThrow(/already verified/);
  });

  it('the Verifier reports a valid override as an override, not as verified', async () => {
    const w = world();
    await accepted(w);
    await recordOverride('POD-1', { reason: 'Customer accepted the risk in writing' }, 'acc-1', w.d);
    const r = await verdictForAgent('POD-1', w.d);
    expect(r.verdict).not.toBe('verified');
    expect(r.override).toMatchObject({ byName: 'Ada Admin', valid: true });
  });
});

const noCriteria = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Invoice PDF renders blank on Safari.' }] }] };

describe('items without an acceptance criteria section', () => {
  it('pass the gate when they never had requirements, and the panel says why', async () => {
    const w = world();
    w.issue.fields.description = noCriteria;
    const g = await gateDecision('POD-1', w.d);
    expect(g).toMatchObject({ allow: true, reason: 'no-criteria' });
    const s = await getPanelState('POD-1', w.d);
    expect(s.criteria).toEqual([]);
    expect(s.criteriaRemoved).toBe(false);
  });

  it('are blocked when the section was removed after requirements were accepted', async () => {
    const w = world();
    await accepted(w);
    w.issue.fields.description = noCriteria;
    const g = await gateDecision('POD-1', w.d);
    expect(g).toMatchObject({ allow: false, reason: 'criteria-removed' });
    expect(g.message).toContain(CRITERIA_REMOVED);
    expect((await getPanelState('POD-1', w.d)).criteriaRemoved).toBe(true);
  });

  it('a removed section can still be overridden with a reason', async () => {
    const w = world();
    await accepted(w);
    w.issue.fields.description = noCriteria;
    await recordOverride('POD-1', { reason: 'Criteria moved to the linked epic' }, 'acc-1', w.d);
    expect(await gateDecision('POD-1', w.d)).toMatchObject({ allow: true, reason: 'override' });
  });

  it('restoring the section brings back the normal check', async () => {
    const w = world();
    await accepted(w);
    const original = w.issue.fields.description;
    w.issue.fields.description = noCriteria;
    expect((await gateDecision('POD-1', w.d)).reason).toBe('criteria-removed');
    w.issue.fields.description = original;
    const g = await gateDecision('POD-1', w.d);
    expect(['unverified', 'contradicted']).toContain(g.reason);
  });
});

describe('override audit comment', () => {
  it('stops applying when its audit comment is deleted, and the gate says why', async () => {
    const w = world();
    await accepted(w);
    await recordOverride('POD-1', { reason: 'Customer accepted the risk in writing' }, 'acc-1', w.d);
    await w.d.requester(`/rest/api/3/issue/POD-1/comment/${w.comments[0].id}`, { method: 'DELETE' });
    const s = await getPanelState('POD-1', w.d);
    expect(s.override).toMatchObject({ valid: false, whyInvalid: 'audit-comment-missing' });
    const g = await gateDecision('POD-1', w.d);
    expect(g.allow).toBe(false);
    expect(g.message).toContain('audit comment was deleted');
  });
});

const confluenceLink = (id, title = 'Wiki Page') => ({
  id, globalId: `appId=x&pageId=${id}`, relationship: 'Wiki Page',
  application: { type: 'com.atlassian.confluence', name: 'System Confluence' },
  object: { url: `https://site.atlassian.net/wiki/pages/viewpage.action?pageId=${id}`, title },
});

describe('Confluence titles the app cannot see', () => {
  it('a placeholder title matches nothing until a viewer confirms it', () => {
    const [l] = remoteLinksOf([confluenceLink(77)]);
    expect(l).toMatchObject({ source: 'confluence', title: '', titleSource: 'unconfirmed' });
    const [c] = remoteLinksOf([confluenceLink(77)], { 77: { title: 'Export runbook' } });
    expect(c).toMatchObject({ title: 'Export runbook', titleSource: 'viewer' });
    const [real] = remoteLinksOf([confluenceLink(78, 'Visible runbook')], { 78: { title: 'Other' } });
    expect(real).toMatchObject({ title: 'Visible runbook', titleSource: 'link' });
  });

  async function runbookWorld() {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    await acceptRequirements('POD-1', Object.fromEntries(s.criteria.map((c) => [c.id, { type: 'linkedDoc', titleContains: 'playbook' }])), w.d);
    w.extraLinks.push(confluenceLink(77));
    return w;
  }

  it('explains why an unconfirmed Confluence page does not count', async () => {
    const w = await runbookWorld();
    const s = await getPanelState('POD-1', w.d);
    expect(s.verdict.verdict).toBe('unverified');
    expect(s.verdict.results[0].reason).toContain('the app cannot see yet');
  });

  it('a confirmed title counts, is labelled as viewer-confirmed, and stores no account data', async () => {
    const w = await runbookWorld();
    const s = await confirmLinkTitles('POD-1', { 77: 'Export playbook' }, w.d);
    expect(s.verdict.verdict).toBe('verified');
    expect(s.verdict.results[0].reason).toBe('Linked doc "Export playbook" (Confluence page, title confirmed by a viewer with access).');
    const saved = w.props['proof-of-done-link-titles'];
    expect(Object.keys(saved)).toEqual(['77']);
    expect(Object.keys(saved['77']).sort()).toEqual(['confirmedAt', 'title']);
    expect((await gateDecision('POD-1', w.d)).allow).toBe(true);
  });

  it('ignores titles for unknown links, web links and placeholders', async () => {
    const w = await runbookWorld();
    w.extraLinks.push({ id: 90, object: { url: 'https://example.com', title: 'Wiki Page' } });
    await confirmLinkTitles('POD-1', { 999: 'Export playbook', 90: 'Export playbook', 77: 'Wiki Page' }, w.d);
    expect(w.props['proof-of-done-link-titles']).toBeUndefined();
  });

  it('a renamed page updates the saved title and the evidence', async () => {
    const w = await runbookWorld();
    const a = await confirmLinkTitles('POD-1', { 77: 'Export playbook' }, w.d);
    const b = await confirmLinkTitles('POD-1', { 77: 'Export guide' }, w.d);
    expect(b.verdict.hash).not.toBe(a.verdict.hash);
    expect(b.verdict.verdict).toBe('unverified');
  });
});
