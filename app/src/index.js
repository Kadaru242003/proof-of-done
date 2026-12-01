// Resolver for the panel and the setup page.
import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { seedLock, seedResults, settingsStore } from './forge/adapters';
import { forgeDeps } from './forge/deps';
import { SEED_VERSION } from './core/seedPlan';
import { getPanelState, acceptRequirements, recordCheck, recordOverride } from './core/state';
import { resetDemo } from './core/seed';
import { asAppRequester, asAdminRequester, appIds, gateLock, gateResults } from './forge/adapters';
import { gateKeyFor, gateKeyFrom, listGateProjects, withSafetyCheck, PROJECT_KEY_RE } from './core/gateSetup';

const resolver = new Resolver();
const seedQueue = new Queue({ key: 'seed-queue' });
const SETUP_MODULE = 'pod-setup';
const isSetupPage = (context) => String(context?.moduleKey || '').endsWith(SETUP_MODULE);
// The panel works only on the work item it is shown on. The key comes from Jira's context for the panel,
// never from the browser, so nobody can ask the panel about a work item they are not looking at.
const panelIssueKey = (payload, context) => {
  const k = String(context?.extension?.issue?.key || '');
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(k)) throw new Error('This only works from the Proof of Done panel on a work item.');
  if (payload?.issueKey && String(payload.issueKey) !== k) throw new Error('This panel can only change the work item it is shown on.');
  return k;
};

// Panel
resolver.define('getState', async ({ payload, context }) => getPanelState(panelIssueKey(payload, context), forgeDeps(context)));
resolver.define('acceptAll', async ({ payload, context }) => acceptRequirements(panelIssueKey(payload, context), payload.requirements, forgeDeps(context)));
resolver.define('recordOverride', async ({ payload, context }) => recordOverride(panelIssueKey(payload, context), { reason: payload?.reason }, context.accountId, forgeDeps(context)));
resolver.define('recordCheck', async ({ payload, context }) => recordCheck(panelIssueKey(payload, context), payload, context.accountId, forgeDeps(context)));

// Setup page: start the seed in the background. Safe to click twice.
resolver.define('startSeed', async ({ context }) => {
  if (!isSetupPage(context)) throw new Error('Only the setup page can start the seed.');
  const last = await seedResults.get();
  const finished = ['seeded', 'resumed', 'upgraded', 'already-seeded'].includes(last?.status);
  if (finished && last.version === SEED_VERSION && !last.nameNote) return { status: 'already-seeded', project: last.project };
  if (!(await seedLock.acquire())) return { status: 'running' };
  try {
    await seedResults.set({ status: 'running', at: new Date().toISOString() });
    await seedQueue.push({ body: { leadAccountId: context.accountId } });
    return { status: 'started' };
  } catch (e) {
    await seedLock.release();
    await seedResults.set({ status: 'failed', error: String(e?.message || e), at: new Date().toISOString() });
    return { status: 'failed', error: String(e?.message || e) };
  }
});

resolver.define('seedStatus', async () => {
  const [result, running] = await Promise.all([seedResults.get(), seedLock.isHeld()]);
  return { running, result: result || null, currentVersion: SEED_VERSION };
});

// Setup page: put the seeded items back to their seeded state (for verification runs and video takes).
resolver.define('resetDemo', async ({ context }) => {
  if (!isSetupPage(context)) throw new Error('Only the setup page can reset the demo.');
  return resetDemo({ requester: asAppRequester });
});

// Setup page: per-site AI toggle. The global kill switch still has the final say.
resolver.define('getSettings', async () => {
  const s = await settingsStore.get();
  return { llmEnabled: s.llmEnabled !== false, killSwitchOn: String(process.env.LLM_ENABLED || '').toLowerCase() === 'true' };
});
resolver.define('setLlmEnabled', async ({ payload, context }) => {
  if (!isSetupPage(context)) throw new Error('Only the setup page can change settings.');
  await settingsStore.set({ llmEnabled: Boolean(payload?.enabled) });
  return { llmEnabled: Boolean(payload?.enabled) };
});

// Setup page: the Done gate on PODEMO's workflow.
const gateKey = (context) => {
  try { const { appId, environmentId } = appIds(); return gateKeyFor(appId, environmentId); } catch { return gateKeyFrom(context?.localId); }
};
resolver.define('gateStatus', async ({ context }) => {
  if (!isSetupPage(context)) throw new Error('Only the setup page can read the gate status.');
  const key = gateKey(context);
  const [list, last] = await Promise.all([
    listGateProjects(asAdminRequester, key).catch((e) => ({ error: String(e?.message || e) })),
    gateResults.get(),
  ]);
  return { ...list, last: last || null };
});
const runGate = (action) => async ({ payload, context }) => {
  if (!isSetupPage(context)) throw new Error('Only the setup page can change the gate.');
  const projectKey = String(payload?.projectKey || '');
  if (!PROJECT_KEY_RE.test(projectKey)) throw new Error('Choose a project.');
  if (!(await gateLock.acquire())) return { status: 'running', projectKey };
  try {
    const result = await withSafetyCheck(asAdminRequester, gateKey(context), action, projectKey);
    const record = { action, projectKey, ...result, at: new Date().toISOString() };
    console.log(JSON.stringify({ evt: 'gate', ...record }));
    await gateResults.set(record);
    return record;
  } catch (e) {
    const record = { action, projectKey, status: 'failed', error: String(e?.message || e), at: new Date().toISOString() };
    console.log(JSON.stringify({ evt: 'gate', ...record }));
    await gateResults.set(record);
    return record;
  } finally {
    await gateLock.release();
  }
};
resolver.define('attachGate', runGate('attach'));
resolver.define('removeGate', runGate('remove'));

export const handler = resolver.getDefinitions();
