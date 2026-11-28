// Forge adapters: the only place that touches @forge/api and @forge/kvs directly.
import api, { assumeTrustedRoute } from '@forge/api';
import { kvs } from '@forge/kvs';

// Paths are built by our own code with encodeURIComponent on every user-supplied part.
export const asAppRequester = (path, init) => api.asApp().requestJira(assumeTrustedRoute(path), init);

const SEED_LOCK = 'seed:lock';
export const SEED_RESULT = 'seed:result';

export const seedLock = {
  // Atomic: fails if another seed already holds the lock. The lock expires on its own after 15 minutes.
  acquire: async () => {
    try {
      await kvs.set(SEED_LOCK, { at: new Date().toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 15, unit: 'MINUTES' } });
      return true;
    } catch {
      return false;
    }
  },
  release: async () => { await kvs.delete(SEED_LOCK); },
  isHeld: async () => Boolean(await kvs.get(SEED_LOCK)),
};

export const seedResults = {
  get: () => kvs.get(SEED_RESULT),
  set: (value) => kvs.set(SEED_RESULT, value),
};
