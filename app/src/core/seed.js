// Idempotent demo seed. Safe to click twice, safe to resume after a failure.
// Progress is stored as a Jira project property, so it survives app reinstalls.
import { ITEMS, HELPERS, DOCS_BASE, SEED_VERSION } from './seedPlan';
import { PROP_CHECKS } from './collect';

export const PROJECT_KEYS = ['POD', 'PODEMO'];
export const PROJECT_PROP = 'proof-of-done-seed';
const TEMPLATE = 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic';

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };
const adf = (...lines) => ({ type: 'doc', version: 1, content: lines.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

function client(requester) {
  const call = async (path, method = 'GET', body) => {
    const res = await requester(path, { method, headers: JSON_HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json());
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { ok: res.ok, status: res.status, json };
  };
  const must = async (path, method, body) => {
    const r = await call(path, method, body);
    if (!r.ok) throw new Error(`Jira ${r.status} on ${method || 'GET'} ${path.split('?')[0]}`);
    return r.json;
  };
  return { call, must };
}

// Picks POD, or PODEMO if POD belongs to someone else. Returns { key, state, created }.
async function findOrCreateProject(jira, leadAccountId) {
  for (const key of PROJECT_KEYS) {
    const p = await jira.call(`/rest/api/3/project/${key}`);
    if (p.ok) {
      const prop = await jira.call(`/rest/api/3/project/${key}/properties/${PROJECT_PROP}`);
      if (prop.ok) return { key, state: prop.json.value, created: false };
      continue; // key taken by a project we did not create
    }
    if (p.status !== 404) throw new Error(`Jira ${p.status} looking up project ${key}`);
    // Jira reserves keys and names of projects in the trash. Ask before creating.
    const keyCheck = await jira.call(`/rest/api/3/projectvalidate/key?key=${key}`);
    if (keyCheck.ok && keyCheck.json?.errors?.projectKey) continue;
    const nameCheck = await jira.call(`/rest/api/3/projectvalidate/validProjectName?name=${encodeURIComponent('Proof of Done Demo')}`);
    const name = nameCheck.ok && typeof nameCheck.json === 'string' ? nameCheck.json : `Proof of Done Demo ${key}`;
    const made = await jira.call('/rest/api/3/project', 'POST', {
      key, name, projectTypeKey: 'software', projectTemplateKey: TEMPLATE, leadAccountId,
    });
    if (made.status === 400 && made.json?.errors?.projectKey) continue;
    if (!made.ok) {
      const why = [...(made.json?.errorMessages || []), ...Object.values(made.json?.errors || {})].join(' ') || 'no details';
      throw new Error(`Jira ${made.status} creating project ${key}: ${why}`);
    }
    const state = { version: SEED_VERSION, complete: false, helpers: {}, items: {} };
    await jira.must(`/rest/api/3/project/${key}/properties/${PROJECT_PROP}`, 'PUT', state);
    return { key, state, created: true };
  }
  throw new Error('Both POD and PODEMO are taken by other projects. Rename one and try again.');
}

async function saveState(jira, key, state) {
  await jira.must(`/rest/api/3/project/${key}/properties/${PROJECT_PROP}`, 'PUT', state);
}

async function createIssue(jira, projectKey, summary, type, description) {
  const fields = { project: { key: projectKey }, summary, issuetype: { name: type } };
  if (description) fields.description = description;
  const r = await jira.must('/rest/api/3/issue', 'POST', { fields });
  return r.key;
}

async function resolve(jira, issueKey) {
  const t = await jira.must(`/rest/api/3/issue/${issueKey}/transitions`);
  const done = (t.transitions || []).find((x) => x.to?.statusCategory?.key === 'done');
  if (!done) throw new Error(`No transition to a Done status for ${issueKey}`);
  await jira.must(`/rest/api/3/issue/${issueKey}/transitions`, 'POST', { transition: { id: done.id } });
}

async function seedItem(jira, projectKey, item, helperKeys) {
  const description = adf(`Demo scenario: ${item.ref}.`, 'Acceptance criteria:', ...item.criteria.map((c, i) => `${i + 1}. ${c}`));
  const key = await createIssue(jira, projectKey, item.summary, 'Story', description);
  for (const d of item.docs) {
    await jira.must(`/rest/api/3/issue/${key}/remotelink`, 'POST', {
      globalId: `proof-of-done-seed:${item.ref}:${d.file}`,
      object: { url: DOCS_BASE + d.file, title: d.title },
    });
  }
  if (item.checks.length) {
    await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_CHECKS}`, 'PUT',
      item.checks.map((c) => ({ ...c, by: 'seed', link: null })));
  }
  for (const h of item.relates || []) {
    await jira.must('/rest/api/3/issueLink', 'POST', { type: { name: 'Relates' }, inwardIssue: { key }, outwardIssue: { key: helperKeys[h] } });
  }
  for (const h of item.blockedBy || []) {
    // inwardIssue blocks outwardIssue: the helper bug blocks this item.
    await jira.must('/rest/api/3/issueLink', 'POST', { type: { name: 'Blocks' }, inwardIssue: { key: helperKeys[h] }, outwardIssue: { key } });
  }
  if (item.claimComment) {
    await jira.must(`/rest/api/3/issue/${key}/comment`, 'POST', { body: adf(item.claimComment) });
  }
  return key;
}

// deps: { requester, lock: { acquire(): Promise<boolean>, release(): Promise<void> }, leadAccountId }
export async function runSeed({ requester, lock, leadAccountId }) {
  if (!(await lock.acquire())) return { status: 'running', message: 'A seed is already running. Wait a moment and refresh.' };
  const jira = client(requester);
  try {
    const { key, state, created } = await findOrCreateProject(jira, leadAccountId);
    if (state.complete) return { status: 'already-seeded', project: key, items: state.items };
    for (const [ref, h] of Object.entries(HELPERS)) {
      if (state.helpers[ref]) continue;
      const hk = await createIssue(jira, key, h.summary, h.type);
      if (h.resolve) await resolve(jira, hk);
      state.helpers[ref] = hk;
      await saveState(jira, key, state);
    }
    for (const item of ITEMS) {
      if (state.items[item.ref]) continue;
      state.items[item.ref] = await seedItem(jira, key, item, state.helpers);
      await saveState(jira, key, state);
    }
    state.complete = true;
    await saveState(jira, key, state);
    return { status: created ? 'seeded' : 'resumed', project: key, items: state.items, helpers: state.helpers };
  } finally {
    await lock.release();
  }
}
