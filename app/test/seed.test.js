import { describe, it, expect } from 'vitest';
import { runSeed } from '../src/core/seed';
import { ITEMS, HELPERS } from '../src/core/seedPlan';
import { parseCriteria } from '../src/core/criteria';
import { makeFakeJira, makeLock } from './fakeJira';

const issuesCreated = (calls) => calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/issue').length;
const TOTAL = ITEMS.length + Object.keys(HELPERS).length;

describe('runSeed', () => {
  it('creates the POD project, 2 helpers and 7 items', async () => {
    const jira = makeFakeJira();
    const r = await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    expect(r.status).toBe('seeded');
    expect(r.project).toBe('POD');
    expect(Object.keys(r.items)).toHaveLength(7);
    expect(issuesCreated(jira.calls)).toBe(TOTAL);
  });

  it('a second click changes nothing', async () => {
    const jira = makeFakeJira();
    const lock = makeLock();
    await runSeed({ requester: jira.requester, lock, leadAccountId: 'u1' });
    const before = jira.calls.length;
    const r = await runSeed({ requester: jira.requester, lock, leadAccountId: 'u1' });
    expect(r.status).toBe('already-seeded');
    expect(jira.calls.slice(before).every((c) => c.method === 'GET')).toBe(true);
  });

  it('refuses to run while another seed holds the lock', async () => {
    const jira = makeFakeJira();
    const lock = makeLock();
    lock.hold();
    const r = await runSeed({ requester: jira.requester, lock, leadAccountId: 'u1' });
    expect(r.status).toBe('running');
    expect(jira.calls).toHaveLength(0);
  });

  it('uses PODEMO when POD belongs to another project, and never touches it', async () => {
    const jira = makeFakeJira({ existingProjects: { POD: { key: 'POD', id: '1' } } });
    const r = await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    expect(r.project).toBe('PODEMO');
    expect(Object.keys(jira.db.issues).every((k) => k.startsWith('PODEMO-'))).toBe(true);
  });

  it('falls back to PODEMO when POD is reserved by a project in the trash', async () => {
    const jira = makeFakeJira({ reservedKeys: ['POD'] });
    const r = await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    expect(r.project).toBe('PODEMO');
  });

  it('picks a free project name when the trash still holds "Proof of Done Demo"', async () => {
    const jira = makeFakeJira({ reservedKeys: ['POD'], reservedNames: ['Proof of Done Demo'] });
    const r = await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    expect(r.project).toBe('PODEMO');
    expect(jira.db.projects.PODEMO.name).toBe('Proof of Done Demo 2');
  });

  it('shows Jira\'s own message when project creation fails for another reason', async () => {
    const jira = makeFakeJira();
    const real = jira.requester;
    const failing = async (path, init) => (path === '/rest/api/3/project' && init.method === 'POST'
      ? { ok: false, status: 400, text: async () => JSON.stringify({ errorMessages: ['Template not found'], errors: {} }) }
      : real(path, init));
    await expect(runSeed({ requester: failing, lock: makeLock(), leadAccountId: 'u1' })).rejects.toThrow('Template not found');
  });

  it('resumes after a failure without duplicating anything', async () => {
    const jira = makeFakeJira({ failOnIssueNumber: 5 });
    const lock = makeLock();
    await expect(runSeed({ requester: jira.requester, lock, leadAccountId: 'u1' })).rejects.toThrow('Jira 500');
    const r = await runSeed({ requester: jira.requester, lock, leadAccountId: 'u1' });
    expect(r.status).toBe('resumed');
    expect(Object.keys(jira.db.issues)).toHaveLength(TOTAL);
  });

  it('writes descriptions the parser reads back exactly', async () => {
    const jira = makeFakeJira();
    const r = await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    for (const item of ITEMS) {
      const issue = jira.db.issues[r.items[item.ref]];
      expect(parseCriteria(issue.fields.description).map((c) => c.text)).toEqual(item.criteria);
    }
  });

  it('links docs as web links, resolves the QA helper, leaves the blocker open, links the blocker as blocking', async () => {
    const jira = makeFakeJira();
    const r = await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    const docs = jira.db.remote[r.items.verified];
    expect(docs[0].object.url).toMatch(/^https:\/\/github\.com\/Kadaru242003\/proof-of-done\/blob\/main\/docs\/demo\//);
    expect(docs[0].application).toBeUndefined();
    expect(jira.db.issues[r.helpers.qaTask].status).toBe('Done');
    expect(jira.db.issues[r.helpers.invoiceBlocker].status).toBe('To Do');
    const block = jira.db.links.find((l) => l.type.name === 'Blocks');
    expect(block).toEqual({ type: { name: 'Blocks' }, inwardIssue: { key: r.helpers.invoiceBlocker }, outwardIssue: { key: r.items.openBlocker } });
  });

  it('stores check records as issue properties with fixed timestamps', async () => {
    const jira = makeFakeJira();
    const r = await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    const checks = jira.db.issueProps[`${r.items.failAfterPass}:proof-of-done-checks`];
    expect(checks.map((c) => c.result)).toEqual(['PASS', 'FAIL']);
    expect(checks[0].at).toBe('2026-12-01T09:00:00.000Z');
  });

  it('never writes accepted requirements: the demo starts at Accept all', async () => {
    const jira = makeFakeJira();
    await runSeed({ requester: jira.requester, lock: makeLock(), leadAccountId: 'u1' });
    expect(Object.keys(jira.db.issueProps).some((k) => k.endsWith(':proof-of-done-requirements'))).toBe(false);
  });
});
