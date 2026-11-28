// Background seed worker. Runs from the seed queue, so it is not limited by UI call timeouts.
import { runSeed, SeedBlockedError } from './core/seed';
import { asAppRequester, seedLock, seedResults } from './forge/adapters';

export const run = async (event) => {
  const leadAccountId = event?.body?.leadAccountId;
  const started = Date.now();
  // The resolver already took the lock; the worker only releases it.
  const lock = { acquire: async () => true, release: seedLock.release };
  try {
    const result = await runSeed({ requester: asAppRequester, lock, leadAccountId });
    await seedResults.set({ ...result, ms: Date.now() - started, at: new Date().toISOString() });
    console.log(JSON.stringify({ evt: 'seed', status: result.status, project: result.project, ms: Date.now() - started }));
  } catch (e) {
    const blocked = e instanceof SeedBlockedError; // instanceof survives minified class names
    await seedResults.set({ status: blocked ? 'blocked' : 'failed', error: String(e?.message || e), ms: Date.now() - started, at: new Date().toISOString() });
    console.error(JSON.stringify({ evt: 'seed_failed', message: String(e?.message || e) }));
  }
};
