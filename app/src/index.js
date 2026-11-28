// Resolver for the panel and the setup page.
import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { collect } from './core/collect';
import { suggestAll } from './core/suggest';
import { asAppRequester, seedLock, seedResults } from './forge/adapters';

const resolver = new Resolver();
const seedQueue = new Queue({ key: 'seed-queue' });

// Panel (Spec 1): read-only view of criteria, rules suggestions and evidence, plus the hash.
resolver.define('getState', async ({ payload }) => {
  const issueKey = payload?.issueKey;
  if (!issueKey) return { error: 'No work item in context.' };
  const r = await collect(issueKey, { requester: asAppRequester });
  return {
    issueKey: r.issueKey,
    criteria: r.criteria,
    accepted: r.requirements,
    suggestions: suggestAll(r.criteria),
    evidence: r.evidence,
    hash: r.hash,
  };
});

// Setup page: start the seed in the background. Safe to click twice.
resolver.define('startSeed', async ({ context }) => {
  const last = await seedResults.get();
  if (last?.status === 'seeded' || last?.status === 'resumed' || last?.status === 'already-seeded') {
    return { status: 'already-seeded', project: last.project };
  }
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
  return { running, result: result || null };
});

export const handler = resolver.getDefinitions();
