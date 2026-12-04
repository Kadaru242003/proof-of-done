import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gateDecision, ERROR_MESSAGE, CRITERIA_REMOVED } from '../src/core/gate';
import { getPanelState, acceptRequirements, recordCheck, recordOverride, verdictForAgent } from '../src/core/state';
import { remoteLinksOf } from '../src/core/evidence';
import { describeLinkSource } from '../src/core/describe';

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
      if (init.method === 'POST') { const c = { id: String(1000 + comments.length), author: { accountType: 'app' }, ...JSON.parse(init.body) }; comments.push(c); return ok({ id: c.id }); }
      if (init.method === 'DELETE') { const id = p.split('/').pop(); comments.splice(comments.findIndex((c) => c.id === id), 1); return ok({}); }
      return ok({ startAt: 0, total: comments.length, comments: comments.map((c) => ({ id: c.id, body: c.body, author: c.author, created: c.created })) });
    }
    if (p.startsWith('/rest/api/3/issue/POD-1?')) return ok({ ...issue, properties: { ...props } });
    if (p === '/rest/api/3/issue/POD-1/remotelink') return ok([...fx.remotelinks, ...extraLinks]);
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

  it('an override cannot be moved to new evidence by editing its stored hash', async () => {
    const w = world();
    await accepted(w);
    await recordOverride('POD-1', { reason: 'Shipped behind a flag, QA tomorrow' }, 'acc-1', w.d);
    expect(JSON.stringify(w.comments[0])).toContain(`evidence ${w.props['proof-of-done-override'].hash.slice(0, 8)}`);
    // The evidence changes; someone rewrites the stored override to the new hash, keeping the old comment.
    await recordCheck('POD-1', { name: 'Smoke', result: 'FAIL' }, 'acc-1', w.d);
    const now = await getPanelState('POD-1', w.d);
    w.props['proof-of-done-override'] = { ...w.props['proof-of-done-override'], hash: now.verdict.hash };
    const g = await gateDecision('POD-1', w.d);
    expect(g.allow).toBe(false);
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

// As the app sees it: link 'self' addresses point at Atlassian's API gateway, not the site.
const SELF = (id) => `https://api.atlassian.com/ex/jira/cloud-1/rest/api/3/issue/POD-1/remotelink/${id}`;
const confluenceLink = (id, title = 'Wiki Page') => ({
  id, self: SELF(id), globalId: `appId=x&pageId=${id}`, relationship: 'Wiki Page',
  application: { type: 'com.atlassian.confluence', name: 'System Confluence' },
  object: { url: `https://site.atlassian.net/wiki/pages/viewpage.action?pageId=${id}`, title },
});
const webLink = (id, url, title) => ({ id, self: SELF(id), object: { url, title } });

describe('Confluence links', () => {
  it('labels same-site Confluence web links honestly, and only those', () => {
    const links = remoteLinksOf([
      webLink(1, 'https://site.atlassian.net/wiki/spaces/ENG/pages/123/Export+runbook', 'Export playbook'),
      webLink(2, 'https://other.atlassian.net/wiki/spaces/ENG/pages/9/x', 'Other site page'),
      webLink(3, 'https://site.atlassian.net/browse/POD-2', 'Not a wiki page'),
    ], 'site.atlassian.net');
    expect(links.map((l) => l.source)).toEqual(['confluence-web', 'web', 'web']);
    expect(links[0].title).toBe('Export playbook');
    // Without the site host nothing is claimed as this site's Confluence.
    expect(remoteLinksOf([webLink(1, 'https://site.atlassian.net/wiki/x/E4A7', 'Export playbook')])[0].source).toBe('web');
  });

  it('a Jira Confluence link with a placeholder title matches nothing, and the reason says what to do', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    await acceptRequirements('POD-1', Object.fromEntries(s.criteria.map((c) => [c.id, { type: 'linkedDoc', titleContains: 'playbook' }])), w.d);
    w.extraLinks.push(confluenceLink(77));
    const after = await getPanelState('POD-1', w.d);
    expect(after.verdict.verdict).toBe('unverified');
    expect(after.verdict.results[0].reason).toContain('cannot be read by the app. Add the page address with "Add web link"');
    expect(after.evidence.remoteLinks.find((l) => l.id === '77')).toMatchObject({ title: '', titleSource: 'hidden' });
  });

  it('a same-site Confluence web link counts, labelled as linked as a web link with the title as entered', async () => {
    const w = world();
    const s = await getPanelState('POD-1', w.d);
    await acceptRequirements('POD-1', Object.fromEntries(s.criteria.map((c) => [c.id, { type: 'linkedDoc', titleContains: 'playbook' }])), w.d);
    w.extraLinks.push(webLink(78, 'https://site.atlassian.net/wiki/spaces/ENG/pages/123/Export+playbook', 'Export playbook'));
    const after = await getPanelState('POD-1', w.d);
    expect(after.verdict.verdict).toBe('verified');
    expect(after.verdict.results[0].reason).toBe('Linked doc "Export playbook" (Confluence page on this site, linked as a web link, title as entered).');
    expect(JSON.stringify(w.props)).not.toContain('link-titles');
    expect(describeLinkSource(after.evidence.remoteLinks.find((l) => l.id === '78'))).toBe('Confluence page on this site (linked as a web link, title as entered)');
  });
});

describe('S1: agent claims are shown next to the evidence, never used as evidence', () => {
  const body = (t) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
  const add = (w, text, accountType, created = '2026-11-30T10:00:00.000Z') => w.comments.push({ id: String(5000 + w.comments.length), body: body(text), author: { accountType }, created });

  it('an app comment claiming done is shown, and does not change the verdict or the evidence', async () => {
    const w = world();
    const before = await accepted(w);
    add(w, 'Coding agent update: implemented and tested, ready to close.', 'app');
    const s = await getPanelState('POD-1', w.d);
    expect(s.verdict.hash).toBe(before.verdict.hash);
    expect(s.verdict.verdict).toBe(before.verdict.verdict);
    expect(s.agentClaim).toMatchObject({ backed: false, text: 'Coding agent update: implemented and tested, ready to close.' });
    expect(s.agentClaim.line).toMatch(/^An agent said this is done, but the evidence does not back it: \d of \d criteria\.$/);
  });

  it('ignores people, app comments without a claim, and the app\'s own audit comments', async () => {
    const w = world();
    await accepted(w);
    add(w, 'I think this is done', 'atlassian');
    add(w, 'Build started for branch feature/x', 'app');
    add(w, 'Proof of Done check recorded by someone: Load test PASS.', 'app');
    expect((await getPanelState('POD-1', w.d)).agentClaim).toBeNull();
  });

  it('the gate and verify-completion say an agent claimed it', async () => {
    const w = world();
    await accepted(w);
    add(w, 'Merged and deployed. Done.', 'app');
    const g = await gateDecision('POD-1', w.d);
    expect(g.allow).toBe(false);
    expect(g.message).toMatch(/^Proof of Done: An agent said this is done, but the evidence does not back it\. /);
    const { verifyCompletion } = await import('../src/core/verifyCompletion');
    const r = await verifyCompletion('POD-1', 'acc-1', { ...w.d, canBrowse: async () => true });
    expect(r.text).toContain('An agent said this is done, but the evidence does not back it');
    expect(r.agentClaim).toMatchObject({ backed: false });
  });

  it('if comments cannot be read, audited records stop counting and no claim is shown', async () => {
    const w = world();
    await accepted(w);
    await recordCheck('POD-1', { name: 'Smoke', result: 'PASS' }, 'acc-1', w.d);
    const broken = { ...w.d, requester: async (p, i = {}) => (String(p).includes('/comment') ? { ok: false, status: 503, json: async () => ({}), text: async () => '' } : w.d.requester(p, i)) };
    const s = await getPanelState('POD-1', broken);
    expect(s.uncountedChecks).toBe(1);
    expect(s.agentClaim).toBeNull();
  });
});
