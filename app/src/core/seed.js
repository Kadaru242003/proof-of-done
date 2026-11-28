// Idempotent demo seed. Safe to click twice, safe to resume after a failure, upgrades older seeds in place.
// Always project PODEMO named "Proof of Done Demo", so every site matches the video.
// Progress is stored as a Jira project property, so it survives app reinstalls.
import { ITEMS, HELPERS, SEED_VERSION, PROJECT_KEY, PROJECT_NAME, docUrl } from './seedPlan';
import { PROP_CHECKS, PROP_REQUIREMENTS, PROP_OVERRIDE } from './collect';
import { parseCriteria } from './criteria';
import { suggestAll } from './suggest';

export const PROJECT_PROP = 'proof-of-done-seed';
const TEMPLATE = 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic';

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };
const adf = (...lines) => ({ type: 'doc', version: 1, content: lines.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

export const descriptionFor = (item) => adf(`Demo scenario: ${item.ref}.`, 'Acceptance criteria:', ...item.criteria.map((c, i) => `${i + 1}. ${c}`));

// The planned requirements for an item, keyed by the same criterion IDs the app computes from the description.
export function planFor(item) {
  const criteria = parseCriteria(descriptionFor(item));
  const out = {};
  for (const [id, req] of Object.entries(suggestAll(criteria))) out[id] = { ...req, source: 'rules' };
  return out;
}

function client(requester) {
  const call = async (path, method = 'GET', body) => {
    const res = await requester(path, { method, headers: JSON_HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json());
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { ok: res.ok, status: res.status, json, text };
  };
  const must = async (path, method, body) => {
    const r = await call(path, method, body);
    if (!r.ok) {
      const why = [...(r.json?.errorMessages || []), ...Object.values(r.json?.errors || {})].join(' ');
      throw new Error(`Jira ${r.status} on ${method || 'GET'} ${path.split('?')[0]}${why ? `: ${why}` : ''}`);
    }
    return r.json;
  };
  return { call, must };
}

export class SeedBlockedError extends Error {}

// Jira answers this endpoint with plain text (the name itself), not JSON. Accept both forms.
async function nameIsFree(jira) {
  const r = await jira.call(`/rest/api/3/projectvalidate/validProjectName?name=${encodeURIComponent(PROJECT_NAME)}`);
  if (!r.ok) return false;
  const answer = typeof r.json === 'string' ? r.json : String(r.text || '').trim();
  return answer === PROJECT_NAME;
}

// Returns { state, created, renamed, nameNote }.
async function findOrCreateProject(jira, leadAccountId) {
  const p = await jira.call(`/rest/api/3/project/${PROJECT_KEY}`);
  if (p.ok) {
    const prop = await jira.call(`/rest/api/3/project/${PROJECT_KEY}/properties/${PROJECT_PROP}`);
    if (!prop.ok) {
      throw new SeedBlockedError(`Project ${PROJECT_KEY} already exists and was not created by Proof of Done. Rename its key or remove it, then try again.`);
    }
    let renamed = false;
    let nameNote = null;
    if (p.json?.name !== PROJECT_NAME) {
      if (await nameIsFree(jira)) {
        await jira.must(`/rest/api/3/project/${PROJECT_KEY}`, 'PUT', { name: PROJECT_NAME });
        renamed = true;
      } else {
        nameNote = `The name "${PROJECT_NAME}" is used by another project (possibly one in the trash), so the demo project keeps the name "${p.json?.name}".`;
      }
    }
    return { state: prop.json.value, created: false, renamed, nameNote };
  }
  if (p.status !== 404) throw new Error(`Jira ${p.status} looking up project ${PROJECT_KEY}`);
  const keyCheck = await jira.call(`/rest/api/3/projectvalidate/key?key=${PROJECT_KEY}`);
  if (keyCheck.ok && keyCheck.json?.errors?.projectKey) {
    throw new SeedBlockedError(`The key ${PROJECT_KEY} is reserved: ${keyCheck.json.errors.projectKey} If that project is in the trash, restore it and change its key, or delete it from the trash.`);
  }
  if (!(await nameIsFree(jira))) {
    throw new SeedBlockedError(`The name "${PROJECT_NAME}" is used by another project (possibly one in the trash). Restore it and rename it, or delete it from the trash.`);
  }
  await jira.must('/rest/api/3/project', 'POST', {
    key: PROJECT_KEY, name: PROJECT_NAME, projectTypeKey: 'software', projectTemplateKey: TEMPLATE, leadAccountId,
  });
  const state = { version: SEED_VERSION, complete: false, helpers: {}, items: {}, plan: {} };
  await jira.must(`/rest/api/3/project/${PROJECT_KEY}/properties/${PROJECT_PROP}`, 'PUT', state);
  return { state, created: true, renamed: false, nameNote: null };
}

async function saveState(jira, state) {
  await jira.must(`/rest/api/3/project/${PROJECT_KEY}/properties/${PROJECT_PROP}`, 'PUT', state);
}

async function createIssue(jira, summary, type, description) {
  const fields = { project: { key: PROJECT_KEY }, summary, issuetype: { name: type } };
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

// Same globalId on every run, so Jira updates the link instead of adding a second one.
async function upsertDocLinks(jira, key, item) {
  for (const d of item.docs) {
    await jira.must(`/rest/api/3/issue/${key}/remotelink`, 'POST', {
      globalId: `proof-of-done-seed:${item.ref}:${d.file}`,
      object: { url: docUrl(d.file), title: d.title },
    });
  }
}

async function seedItem(jira, item, helperKeys) {
  const key = await createIssue(jira, item.summary, 'Story', descriptionFor(item));
  await upsertDocLinks(jira, key, item);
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
    const { state, created, renamed, nameNote } = await findOrCreateProject(jira, leadAccountId);
    state.plan ||= {};
    const upToDate = state.complete && state.version === SEED_VERSION;
    if (upToDate) {
      return { status: 'already-seeded', version: SEED_VERSION, project: PROJECT_KEY, items: state.items, renamed, nameNote };
    }
    const upgrading = state.complete && state.version !== SEED_VERSION;
    for (const [ref, h] of Object.entries(HELPERS)) {
      if (state.helpers[ref]) continue;
      const hk = await createIssue(jira, h.summary, h.type);
      if (h.resolve) await resolve(jira, hk);
      state.helpers[ref] = hk;
      await saveState(jira, state);
    }
    for (const item of ITEMS) {
      if (!state.items[item.ref]) {
        state.items[item.ref] = await seedItem(jira, item, state.helpers);
      } else if (upgrading) {
        const key = state.items[item.ref];
        await upsertDocLinks(jira, key, item);
        await jira.must(`/rest/api/3/issue/${key}`, 'PUT', { fields: { description: descriptionFor(item) } });
        await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_CHECKS}`, 'PUT', item.checks.map((c) => ({ ...c, by: 'seed', link: null })));
      }
      state.plan[state.items[item.ref]] = planFor(item);
      await saveState(jira, state);
    }
    state.version = SEED_VERSION;
    state.complete = true;
    await saveState(jira, state);
    return {
      status: created ? 'seeded' : upgrading ? 'upgraded' : 'resumed',
      version: SEED_VERSION, project: PROJECT_KEY, items: state.items, helpers: state.helpers, renamed, nameNote,
    };
  } finally {
    await lock.release();
  }
}

// Reads the plan for one issue. Only issues listed in the PODEMO seed property have a plan.
export async function planForIssue(requester, issueKey) {
  if (!String(issueKey).startsWith(`${PROJECT_KEY}-`)) return null;
  const jira = client(requester);
  const prop = await jira.call(`/rest/api/3/project/${PROJECT_KEY}/properties/${PROJECT_PROP}`);
  return (prop.ok && prop.json?.value?.plan?.[issueKey]) || null;
}

// Puts the 7 seeded items back to their seeded state: no accepted requirements, original check records.
// Only the app's own issue properties are rewritten (never deleted). Work items, links and comments are untouched.
export async function resetDemo({ requester }) {
  const jira = client(requester);
  const prop = await jira.call(`/rest/api/3/project/${PROJECT_KEY}/properties/${PROJECT_PROP}`);
  if (!prop.ok || !prop.json?.value?.complete) throw new SeedBlockedError('No complete demo data found. Create the demo data first.');
  const items = prop.json.value.items;
  for (const item of ITEMS) {
    const key = items[item.ref];
    if (!key) continue;
    await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_REQUIREMENTS}`, 'PUT', {});
    await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_CHECKS}`, 'PUT', item.checks.map((c) => ({ ...c, by: 'seed', link: null })));
    await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_OVERRIDE}`, 'PUT', {});
  }
  return { status: 'reset', items };
}
