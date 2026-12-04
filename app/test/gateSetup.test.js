import { describe, it, expect } from 'vitest';
import { makeWorkflowJira } from './fakeWorkflows';
import { gateKeyFrom, inspectGate, attachGate, removeGate, withSafetyCheck, otherWorkflowsSnapshot, listGateProjects } from '../src/core/gateSetup';

const LOCAL_ID = 'ari:cloud:ecosystem::extension/app-1/env-dev/static/pod-setup';
const KEY = 'ari:cloud:ecosystem::extension/app-1/env-dev/static/pod-done-gate';
const ours = (w) => w.transitions.flatMap((t) => (t.validators || []).filter((v) => v.parameters?.key === KEY).map(() => t.name));

describe('gateKeyFrom', () => {
  it('swaps the module name and keeps app and environment', () => {
    expect(gateKeyFrom(LOCAL_ID)).toBe(KEY);
    expect(gateKeyFrom('ari:cloud:ecosystem::extension/app-1/env-prod/static/pod-setup')).toContain('/env-prod/');
  });
  it('refuses anything that is not an extension id', () => {
    expect(() => gateKeyFrom('nope')).toThrow();
    expect(() => gateKeyFrom(undefined)).toThrow();
  });
});

describe('attachGate', () => {
  it('adds the validator only to the Done transition of PODEMO', async () => {
    const j = makeWorkflowJira();
    const r = await attachGate(j.requester, KEY);
    expect(r.status).toBe('attached');
    expect(ours(j.db.workflows['wf-pod'])).toEqual(['Done']);
    expect(ours(j.db.workflows['wf-mobl'])).toEqual([]);
    expect(ours(j.db.workflows['wf-plat'])).toEqual([]);
    const updates = j.calls.filter((c) => c.path === '/rest/api/3/workflows/update');
    expect(updates).toHaveLength(1);
    expect(updates[0].body.workflows.map((w) => w.id)).toEqual(['wf-pod']);
  });
  it('is idempotent: a second run changes nothing and leaves one validator', async () => {
    const j = makeWorkflowJira();
    await attachGate(j.requester, KEY);
    const r = await attachGate(j.requester, KEY);
    expect(r.status).toBe('already-attached');
    expect(ours(j.db.workflows['wf-pod'])).toEqual(['Done']);
    expect(j.calls.filter((c) => c.path === '/rest/api/3/workflows/update')).toHaveLength(1);
  });
  it('keeps validators other apps or admins already had', async () => {
    const j = makeWorkflowJira();
    j.db.workflows['wf-pod'].transitions[3].validators = [{ ruleKey: 'system:check-field-value', parameters: { fieldKey: 'x' } }];
    await attachGate(j.requester, KEY);
    expect(j.db.workflows['wf-pod'].transitions[3].validators).toHaveLength(2);
  });
  for (const [name, opts, words] of [
    ['scheme shared', { schemeShared: true }, 'shared with other projects'],
    ['workflow shared', { workflowShared: true }, 'used by other workflow schemes'],
    ['per-type workflows', { perTypeMappings: true }, 'different workflows per work type'],
  ]) {
    it(`stops and explains when the ${name}, writing nothing`, async () => {
      const j = makeWorkflowJira(opts);
      const r = await attachGate(j.requester, KEY);
      expect(r.status).toBe('blocked');
      expect(r.reason).toContain(words);
      expect(j.calls.some((c) => c.path === '/rest/api/3/workflows/update')).toBe(false);
    });
  }
});

describe('removeGate', () => {
  it('removes only our validator and frees the transition', async () => {
    const j = makeWorkflowJira();
    j.db.workflows['wf-pod'].transitions[3].validators = [{ ruleKey: 'system:check-field-value', parameters: { fieldKey: 'x' } }];
    await attachGate(j.requester, KEY);
    const r = await removeGate(j.requester, KEY);
    expect(r).toEqual({ status: 'removed', removed: 1 });
    expect(ours(j.db.workflows['wf-pod'])).toEqual([]);
    expect(j.db.workflows['wf-pod'].transitions[3].validators).toHaveLength(1);
  });
  it('does nothing when not attached', async () => {
    const j = makeWorkflowJira();
    expect((await removeGate(j.requester, KEY)).status).toBe('not-attached');
    expect(j.calls.some((c) => c.path === '/rest/api/3/workflows/update')).toBe(false);
  });
  it('leaves another project that happens to use the same validator key alone', async () => {
    const j = makeWorkflowJira({ otherValidators: [{ ruleKey: 'forge:expression-validator', parameters: { key: KEY, config: '' } }] });
    await attachGate(j.requester, KEY);
    await removeGate(j.requester, KEY);
    expect(ours(j.db.workflows['wf-mobl'])).toEqual(['Done']);
  });
});

describe('withSafetyCheck', () => {
  it('reports other workflows unchanged after attach and remove', async () => {
    const j = makeWorkflowJira();
    const a = await withSafetyCheck(j.requester, KEY, 'attach');
    expect(a.status).toBe('attached');
    expect(a.safety).toEqual({ otherWorkflowsChecked: 2, unchanged: true });
    const r = await withSafetyCheck(j.requester, KEY, 'remove');
    expect(r.safety.unchanged).toBe(true);
  });
  it('ignores rule ids that Jira regenerates on every read (built-in workflows do this)', async () => {
    const j = makeWorkflowJira({ volatileRuleIds: true, otherValidators: [{ ruleKey: 'system:check-permission-validator', parameters: { permissionKey: 'CREATE_ISSUES' } }] });
    const a = await withSafetyCheck(j.requester, KEY, 'attach');
    expect(a.safety.unchanged).toBe(true);
  });
  it('the snapshot notices a change to another workflow', async () => {
    const j = makeWorkflowJira();
    const before = await otherWorkflowsSnapshot(j.requester, 'wf-pod');
    j.db.workflows['wf-mobl'].transitions[3].validators.push({ ruleKey: 'x' });
    const after = await otherWorkflowsSnapshot(j.requester, 'wf-pod');
    expect(after.hash).not.toBe(before.hash);
  });
});

describe('inspectGate', () => {
  it('reports attached state and the Done transitions', async () => {
    const j = makeWorkflowJira();
    expect((await inspectGate(j.requester, KEY)).attached).toBe(false);
    await attachGate(j.requester, KEY);
    const i = await inspectGate(j.requester, KEY);
    expect(i.attached).toBe(true);
    expect(i.doneTransitions).toEqual(['Done']);
  });
});

describe('gateKeyFor', () => {
  it('builds the key from app and environment ids', async () => {
    const { gateKeyFor } = await import('../src/core/gateSetup');
    expect(gateKeyFor('app-1', 'env-dev')).toBe(KEY);
    expect(() => gateKeyFor('a/b', 'env')).toThrow();
  });
});

describe('before the demo data exists', () => {
  it('says to create the demo data first instead of showing a Jira error', async () => {
    const j = makeWorkflowJira();
    delete j.db.projects.PODEMO;
    const i = await inspectGate(j.requester, KEY);
    expect(i).toMatchObject({ safe: false, needsDemo: true, reason: 'Create the demo data first, then attach the gate.' });
  });
});

describe('gate on any eligible project', () => {
  it('lists only projects the gate can safely go on, demo first, and counts the rest by reason', async () => {
    const j = makeWorkflowJira({ many: true });
    const r = await listGateProjects(j.requester, KEY);
    expect(r.available.map((p) => p.key)).toEqual(['PODEMO', 'MP']);
    expect(r.unavailable).toEqual({ teamManaged: 1, shared: 2, perType: 1, other: 0 });
    expect(r.demoExists).toBe(true);
    expect(j.calls.some((c) => c.method === 'POST' && c.path === '/rest/api/3/workflows/update')).toBe(false);
  });

  it('attaching to another project changes only that project\'s workflow, and the safety check proves it', async () => {
    const j = makeWorkflowJira({ many: true });
    const r = await withSafetyCheck(j.requester, KEY, 'attach', 'MP');
    expect(r).toMatchObject({ status: 'attached', safety: { unchanged: true } });
    expect(ours(j.db.workflows['wf-mp'])).toEqual(['Done']);
    expect(ours(j.db.workflows['wf-pod'])).toEqual([]);
    expect(ours(j.db.workflows['wf-mobl'])).toEqual([]);
    const list = await listGateProjects(j.requester, KEY);
    expect(list.available.find((p) => p.key === 'MP').attached).toBe(true);
    expect(list.available.find((p) => p.key === 'PODEMO').attached).toBe(false);
  });

  it('remove works per project and leaves the others attached', async () => {
    const j = makeWorkflowJira({ many: true });
    await attachGate(j.requester, KEY, 'MP');
    await attachGate(j.requester, KEY, 'PODEMO');
    const r = await removeGate(j.requester, KEY, 'MP');
    expect(r.status).toBe('removed');
    expect(ours(j.db.workflows['wf-mp'])).toEqual([]);
    expect(ours(j.db.workflows['wf-pod'])).toEqual(['Done']);
  });

  it('refuses shared, per-type and unknown projects without writing anything', async () => {
    const j = makeWorkflowJira({ many: true });
    expect((await attachGate(j.requester, KEY, 'TD')).reason).toContain('shared with other projects');
    expect((await attachGate(j.requester, KEY, 'SD')).reason).toContain('different workflows per work type');
    expect((await attachGate(j.requester, KEY, 'NOPE')).reason).toContain('was not found');
    expect((await attachGate(j.requester, KEY, 'bad key')).reason).toBe('Invalid project key.');
    expect(j.calls.some((c) => c.path === '/rest/api/3/workflows/update')).toBe(false);
  });

  it('on a site with more projects than the list shows, says so and still checks the demo project', async () => {
    const j = makeWorkflowJira({ many: true });
    // Every page returns one project that is not the demo, and says more pages exist.
    const requester = (path, init) => (path.startsWith('/rest/api/3/project/search')
      ? Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ values: [{ id: '10001', key: 'MOBL', name: 'Mobile', style: 'classic' }], isLast: false }) })
      : j.requester(path, init));
    const r = await listGateProjects(requester, KEY);
    expect(r.truncated).toBe(true);
    expect(r.demoExists).toBe(true);
    expect(r.available[0].key).toBe('PODEMO');
  });

  it('before the demo exists, the demo project is simply missing from the list', async () => {
    const j = makeWorkflowJira({ many: true });
    delete j.db.projects.PODEMO;
    const r = await listGateProjects(j.requester, KEY);
    expect(r.demoExists).toBe(false);
    expect(r.available.map((p) => p.key)).toEqual(['MP']);
  });
});
