// Forge adapters: the only place that touches @forge/api and @forge/kvs directly.
import api, { assumeTrustedRoute, getAppContext } from '@forge/api';
import { kvs } from '@forge/kvs';

// Paths are built by our own code with encodeURIComponent on every user-supplied part.
export const asAppRequester = (path, init) => api.asApp().requestJira(assumeTrustedRoute(path), init);

// Workflow changes: try as the app first. If Jira refuses the app, retry as the admin using the setup page.
export const asAdminRequester = async (path, init) => {
  const res = await api.asApp().requestJira(assumeTrustedRoute(path), init);
  if (res.status !== 401 && res.status !== 403) return res;
  console.log(JSON.stringify({ evt: 'gate_asapp_refused', status: res.status, path: path.split('?')[0] }));
  return api.asUser().requestJira(assumeTrustedRoute(path), init);
};

// The app and environment this code runs in, for the gate's extension key.
export const appIds = () => {
  const c = getAppContext();
  return { appId: c.appAri.appId, environmentId: c.environmentAri.environmentId };
};

export const gateLock = {
  acquire: async () => {
    try {
      await kvs.set('gate:lock', { at: new Date().toISOString() }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 2, unit: 'MINUTES' } });
      return true;
    } catch {
      return false;
    }
  },
  release: async () => { await kvs.delete('gate:lock'); },
};
export const gateResults = {
  get: () => kvs.get('gate:result'),
  set: (value) => kvs.set('gate:result', value),
};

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

// Stored verdicts, one per work item. Recomputed only when the evidence hash changes.
export const verdictStore = {
  get: (issueKey) => kvs.get(`verdict:${issueKey}`),
  set: (issueKey, value) => kvs.set(`verdict:${issueKey}`, value),
};

// Per-site settings. The LLM is on for a site unless an admin turns it off on the setup page.
export const settingsStore = {
  get: async () => (await kvs.get('settings')) || {},
  set: async (patch) => kvs.set('settings', { ...((await kvs.get('settings')) || {}), ...patch }),
};

export const llmCache = {
  get: (key) => kvs.get(key),
  set: (key, value) => kvs.set(key, value),
};

// Calls per site per UTC day. Each day's counter expires after 2 days.
export const llmCounter = {
  get: async (day) => (await kvs.get(`llm:count:${day}`)) || 0,
  increment: async (day) => {
    const n = ((await kvs.get(`llm:count:${day}`)) || 0) + 1;
    await kvs.set(`llm:count:${day}`, n, { ttl: { value: 2, unit: 'DAYS' } });
    return n;
  },
};

// Calls per site per UTC month. Each month's counter expires after 40 days.
export const llmMonthly = {
  get: async (month) => (await kvs.get(`llm:month:${month}`)) || 0,
  increment: async (month) => {
    const n = ((await kvs.get(`llm:month:${month}`)) || 0) + 1;
    await kvs.set(`llm:month:${month}`, n, { ttl: { value: 40, unit: 'DAYS' } });
    return n;
  },
};
