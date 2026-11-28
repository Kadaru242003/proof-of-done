// Resolver for the panel and the setup page.
import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { seedLock, seedResults, settingsStore } from './forge/adapters';
import { forgeDeps } from './forge/deps';
import { SEED_VERSION } from './core/seedPlan';
import { getPanelState, acceptRequirements, recordCheck } from './core/state';
import { resetDemo } from './core/seed';
import { asAppRequester } from './forge/adapters';

const resolver = new Resolver();
const seedQueue = new Queue({ key: 'seed-queue' });
const SETUP_MODULE = 'pod-setup';
const isSetupPage = (context) => String(context?.moduleKey || '').endsWith(SETUP_MODULE);
const issueKeyOf = (payload) => {
  const k = String(payload?.issueKey || '');
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(k)) throw new Error('Invalid work item key.');
  return k;
};

// Panel
resolver.define('getState', async ({ payload, context }) => getPanelState(issueKeyOf(payload), forgeDeps(context)));
resolver.define('acceptAll', async ({ payload, context }) => acceptRequirements(issueKeyOf(payload), payload.requirements, forgeDeps(context)));
resolver.define('recordCheck', async ({ payload, context }) => recordCheck(issueKeyOf(payload), payload, context.accountId, forgeDeps(context)));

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

export const handler = resolver.getDefinitions();
