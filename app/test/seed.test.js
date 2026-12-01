import { describe, it, expect } from 'vitest';
import { runSeed, planFor, planForIssue, resetDemo, SeedBlockedError } from '../src/core/seed';
import { ITEMS, HELPERS, SEED_VERSION } from '../src/core/seedPlan';
import { parseCriteria } from '../src/core/criteria';
import { makeFakeJira, makeLock } from './fakeJira';

const issuesCreated = (calls) => calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/issue').length;
const TOTAL = ITEMS.length + Object.keys(HELPERS).length;
const seed = (jira, lock = makeLock()) => runSeed({ requester: jira.requester, lock, leadAccountId: 'u1' });

describe('runSeed: project', () => {
  it('creates PODEMO named "Proof of Done Demo" with 2 helpers and 7 items', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    expect(r).toMatchObject({ status: 'seeded', project: 'PODEMO', version: SEED_VERSION });
    expect(jira.db.projects.PODEMO.name).toBe('Proof of Done Demo');
    expect(Object.keys(r.items)).toHaveLength(7);
    expect(issuesCreated(jira.calls)).toBe(TOTAL);
  });

  it('a second click changes nothing', async () => {
    const jira = makeFakeJira();
    const lock = makeLock();
    await seed(jira, lock);
    const before = jira.calls.length;
    const r = await seed(jira, lock);
    expect(r.status).toBe('already-seeded');
    expect(jira.calls.slice(before).every((c) => c.method === 'GET')).toBe(true);
  });

  it('refuses to run while another seed holds the lock', async () => {
    const jira = makeFakeJira();
    const lock = makeLock();
    lock.hold();
    expect((await seed(jira, lock)).status).toBe('running');
    expect(jira.calls).toHaveLength(0);
  });

  it('stops clearly when PODEMO belongs to someone else, and never touches it', async () => {
    const jira = makeFakeJira({ existingProjects: { PODEMO: { key: 'PODEMO', name: 'Other team', id: '1' } } });
    await expect(seed(jira)).rejects.toThrow(SeedBlockedError);
    expect(Object.keys(jira.db.issues)).toHaveLength(0);
  });

  it('stops clearly when the key is reserved by a trashed project', async () => {
    const jira = makeFakeJira({ reservedKeys: ['PODEMO'] });
    await expect(seed(jira)).rejects.toThrow(/key PODEMO is reserved/);
  });

  it('stops clearly when the name is taken, and never falls back to another name', async () => {
    const jira = makeFakeJira({ reservedNames: ['Proof of Done Demo'] });
    await expect(seed(jira)).rejects.toThrow(/name "Proof of Done Demo" is used/);
    expect(jira.db.projects.PODEMO).toBeUndefined();
  });

  it('renames an existing demo project once the name is free', async () => {
    const jira = makeFakeJira({
      existingProjects: { PODEMO: { key: 'PODEMO', name: 'Proof of Done Demo 2', id: '1' } },
      projectProps: { 'PODEMO:proof-of-done-seed': { version: SEED_VERSION, complete: true, helpers: {}, items: {}, plan: {} } },
    });
    const r = await seed(jira);
    expect(r).toMatchObject({ status: 'already-seeded', renamed: true });
    expect(jira.db.projects.PODEMO.name).toBe('Proof of Done Demo');
  });

  it('keeps the old name and says why when the name is still taken', async () => {
    const jira = makeFakeJira({
      existingProjects: { PODEMO: { key: 'PODEMO', name: 'Proof of Done Demo 2', id: '1' } },
      projectProps: { 'PODEMO:proof-of-done-seed': { version: SEED_VERSION, complete: true, helpers: {}, items: {}, plan: {} } },
      reservedNames: ['Proof of Done Demo'],
    });
    const r = await seed(jira);
    expect(r.renamed).toBe(false);
    expect(r.nameNote).toMatch(/keeps the name "Proof of Done Demo 2"/);
  });

  it('resumes after a failure without duplicating anything', async () => {
    const jira = makeFakeJira({ failOnIssueNumber: 5 });
    const lock = makeLock();
    await expect(seed(jira, lock)).rejects.toThrow('Jira 500');
    const r = await seed(jira, lock);
    expect(r.status).toBe('resumed');
    expect(Object.keys(jira.db.issues)).toHaveLength(TOTAL);
  });
});

describe('runSeed: content', () => {
  it('writes descriptions the parser reads back exactly', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    for (const item of ITEMS) {
      expect(parseCriteria(jira.db.issues[r.items[item.ref]].fields.description).map((c) => c.text)).toEqual(item.criteria);
    }
  });

  it('links docs on github.io as web links; QA helper resolved; blocker open and blocking', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const docs = jira.db.remote[r.items.verified];
    expect(docs[0].object.url).toBe('https://kadaru242003.github.io/proof-of-done/demo/saved-cards-docs.html');
    expect(docs[0].application).toBeUndefined();
    expect(jira.db.issues[r.helpers.qaTask].status).toBe('Done');
    expect(jira.db.issues[r.helpers.invoiceBlocker].status).toBe('Backlog');
    expect(jira.db.links.find((l) => l.type.name === 'Blocks')).toMatchObject({ type: { name: 'Blocks' }, inwardIssue: { key: r.helpers.invoiceBlocker }, outwardIssue: { key: r.items.openBlocker } });
  });

  it('stores check records as issue properties with fixed timestamps', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const checks = jira.db.issueProps[`${r.items.failAfterPass}:proof-of-done-checks`];
    expect(checks.map((c) => c.result)).toEqual(['PASS', 'FAIL']);
    expect(checks[0].at).toBe('2026-11-01T09:00:00.000Z');
  });

  it('never writes accepted requirements: the demo starts at Accept all', async () => {
    const jira = makeFakeJira();
    await seed(jira);
    expect(Object.keys(jira.db.issueProps).some((k) => k.endsWith(':proof-of-done-requirements'))).toBe(false);
  });

  it('stores the plan for each seeded item, keyed by the IDs the app computes', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const state = jira.db.projectProps['PODEMO:proof-of-done-seed'];
    for (const item of ITEMS) {
      const ids = parseCriteria(jira.db.issues[r.items[item.ref]].fields.description).map((c) => c.id);
      expect(Object.keys(state.plan[r.items[item.ref]]).sort()).toEqual([...ids].sort());
    }
  });
});

describe('runSeed: upgrade from s1', () => {
  it('moves doc links to github.io in place and adds the plan, with no new items', async () => {
    const jira = makeFakeJira();
    await seed(jira);
    const state = jira.db.projectProps['PODEMO:proof-of-done-seed'];
    // Pretend this site was seeded by s1: old links, no plan.
    state.version = 's1';
    state.plan = {};
    for (const list of Object.values(jira.db.remote)) for (const l of list) l.object.url = 'https://github.com/old';
    const before = issuesCreated(jira.calls);
    const r = await seed(jira);
    expect(r.status).toBe('upgraded');
    expect(issuesCreated(jira.calls)).toBe(before);
    const all = Object.values(jira.db.remote).flat();
    expect(all.every((l) => l.object.url.startsWith('https://kadaru242003.github.io/'))).toBe(true);
    expect(all).toHaveLength(ITEMS.reduce((n, i) => n + i.docs.length, 0));
    expect(Object.keys(jira.db.projectProps['PODEMO:proof-of-done-seed'].plan)).toHaveLength(7);
  });

  it('rewrites descriptions and seeded checks in place, so wording changes reach existing sites', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const key = r.items.mixed;
    jira.db.issues[key].fields.description = { type: 'doc', version: 1, content: [] };
    jira.db.issueProps[`${key}:proof-of-done-checks`] = [{ name: 'QA sign-off', result: 'PASS' }];
    jira.db.projectProps['PODEMO:proof-of-done-seed'].version = 's3';
    await seed(jira);
    expect(parseCriteria(jira.db.issues[key].fields.description).map((c) => c.text)).toEqual(ITEMS.find((i) => i.ref === 'mixed').criteria);
    expect(jira.db.issueProps[`${key}:proof-of-done-checks`].map((c) => c.name)).toEqual(['QA']);
  });
});

describe('planForIssue (guardrail 1)', () => {
  it('returns a plan only for seeded PODEMO items', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    expect(await planForIssue(jira.requester, r.items.mixed)).toEqual(planFor(ITEMS.find((i) => i.ref === 'mixed')));
    expect(await planForIssue(jira.requester, 'PODEMO-999')).toBeNull();
    expect(await planForIssue(jira.requester, 'PLAT-12')).toBeNull();
  });
});

describe('resetDemo', () => {
  it('restores seeded requirements, checks and overrides', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const k = r.items.failAfterPass;
    jira.db.issueProps[`${k}:proof-of-done-requirements`] = { x: { type: 'noOpenBlocker' } };
    jira.db.issueProps[`${k}:proof-of-done-checks`] = [{ name: 'Load test', result: 'PASS', at: '2026-12-09T00:00:00.000Z', by: 'u' }];
    jira.db.issueProps[`${k}:proof-of-done-override`] = { by: 'u', reason: 'x'.repeat(12), hash: 'h' };
    const out = await resetDemo({ requester: jira.requester });
    expect(out.status).toBe('reset');
    expect(out.problems).toEqual([]);
    expect(jira.db.issueProps[`${k}:proof-of-done-requirements`]).toEqual({});
    expect(jira.db.issueProps[`${k}:proof-of-done-checks`].map((c) => c.result)).toEqual(['PASS', 'FAIL']);
    expect(jira.db.issueProps[`${k}:proof-of-done-override`]).toEqual({});
  });

  it('moves every seeded item back to Backlog, and never touches helpers or other projects', async () => {
    const jira = makeFakeJira({ existingProjects: { PLAT: { key: 'PLAT', name: 'Platform', id: '10500' } } });
    const r = await seed(jira);
    jira.db.issues['PLAT-1'] = { key: 'PLAT-1', fields: { summary: 'Other', project: { key: 'PLAT' } }, status: 'Done' };
    jira.db.issues[r.items.verified].status = 'Done';
    jira.db.issues[r.items.override].status = 'In Progress';
    const before = jira.calls.length;
    const out = await resetDemo({ requester: jira.requester });
    for (const key of Object.values(r.items)) expect(jira.db.issues[key].status).toBe('Backlog');
    expect(out.changed).toContain(`${r.items.verified}: moved from Done to Backlog`);
    const seededKeys = new Set(Object.values(r.items));
    const writes = jira.calls.slice(before).filter((c) => c.method !== 'GET');
    for (const c of writes) {
      const m = c.path.match(/\/issue\/([A-Z]+-\d+)/);
      if (m) expect(seededKeys.has(m[1])).toBe(true);
    }
    expect(jira.db.issues['PLAT-1'].status).toBe('Done');
    expect(jira.db.issues[r.helpers.qaTask].status).toBe('Done');
  });

  it('removes web links added during the demo and keeps the seeded ones', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const k = r.items.waitsForConfluence;
    const v = r.items.verified;
    const seededOnVerified = jira.db.remote[v].length;
    jira.db.remote[k] = [{ id: 900, globalId: 'appId=x&pageId=1', object: { title: 'Export runbook', url: 'https://x.atlassian.net/wiki/1' } }];
    jira.db.remote[v].push({ id: 901, object: { title: 'Extra', url: 'https://example.com' } });
    const out = await resetDemo({ requester: jira.requester });
    expect(jira.db.remote[k]).toEqual([]);
    expect(jira.db.remote[v]).toHaveLength(seededOnVerified);
    expect(out.changed).toContain(`${k}: removed link "Export runbook"`);
  });

  it('removes extra issue links inside PODEMO, restores missing seeded ones, and reports links to other projects', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const blocked = r.items.openBlocker;
    jira.db.links = jira.db.links.filter((l) => l.outwardIssue.key !== blocked); // the demo removed the blocker link
    jira.db.links.push({ id: 950, type: { name: 'Relates' }, inwardIssue: { key: r.items.mixed }, outwardIssue: { key: r.items.agentClaim } });
    jira.db.links.push({ id: 951, type: { name: 'Relates' }, inwardIssue: { key: r.items.mixed }, outwardIssue: { key: 'PLAT-7' } });
    const out = await resetDemo({ requester: jira.requester });
    expect(jira.db.links.some((l) => l.id === 950)).toBe(false);
    expect(jira.db.links.some((l) => l.id === 951)).toBe(true);
    expect(jira.db.links.some((l) => l.type.name === 'Blocks' && l.inwardIssue.key === r.helpers.invoiceBlocker && l.outwardIssue.key === blocked)).toBe(true);
    expect(out.status).toBe('partial');
    expect(out.problems.join(' ')).toContain('PLAT-7 in another project');
  });

  it('reports attachments and helpers out of place instead of claiming success', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    jira.db.attachments[r.items.mixed] = [{ filename: 'a11y-report.pdf' }];
    jira.db.issues[r.helpers.invoiceBlocker].status = 'Done';
    const out = await resetDemo({ requester: jira.requester });
    expect(out.status).toBe('partial');
    expect(out.problems.join(' ')).toContain('a11y-report.pdf');
    expect(out.problems.join(' ')).toContain('should be open for the demo');
    expect(jira.db.issues[r.helpers.invoiceBlocker].status).toBe('Done');
  });

  it('restores an edited summary and description', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const k = r.items.mixed;
    jira.db.issues[k].fields.summary = 'changed';
    jira.db.issues[k].fields.description = { type: 'doc', version: 1, content: [] };
    await resetDemo({ requester: jira.requester });
    expect(jira.db.issues[k].fields.summary).toBe('Profile: avatar upload');
    expect(JSON.stringify(jira.db.issues[k].fields.description)).toContain('Accessibility check passes');
  });

  it('refuses when there is no demo data', async () => {
    await expect(resetDemo({ requester: makeFakeJira().requester })).rejects.toThrow('Create the demo data first');
  });
});

describe('reset wording for Jira Confluence links', () => {
  it('says "a Confluence page link" instead of the placeholder title', async () => {
    const jira = makeFakeJira();
    const r = await seed(jira);
    const k = r.items.waitsForConfluence;
    jira.db.remote[k] = [{ id: 901, globalId: 'appId=x&pageId=1', relationship: 'Wiki Page', application: { type: 'com.atlassian.confluence' }, object: { title: 'Wiki Page', url: 'https://s.atlassian.net/wiki/pages/viewpage.action?pageId=1' } }];
    const out = await resetDemo({ requester: jira.requester });
    expect(out.changed).toContain(`${k}: removed a Confluence page link`);
  });
});
