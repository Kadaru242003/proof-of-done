// Idempotent demo seed. Safe to click twice, safe to resume after a failure, upgrades older seeds in place.
// Always project PODEMO named "Proof of Done Demo", so every site matches the video.
// Progress is stored as a Jira project property, so it survives app reinstalls.
import { ITEMS, HELPERS, SEED_VERSION, PROJECT_KEY, PROJECT_NAME, docUrl } from './seedPlan';
import { PROP_CHECKS, PROP_REQUIREMENTS, PROP_OVERRIDE } from './collect';
import { parseCriteria } from './criteria';
import { suggestAll } from './suggest';
import { isPlaceholderTitle } from './evidence';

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
  const made = await jira.call('/rest/api/3/project', 'POST', {
    key: PROJECT_KEY, name: PROJECT_NAME, projectTypeKey: 'software', projectTemplateKey: TEMPLATE, leadAccountId,
  });
  if (made.status === 401 || made.status === 403) {
    throw new SeedBlockedError(`Jira did not let the app create the ${PROJECT_KEY} project (Jira ${made.status}). Install the app as a Jira administrator on a site with Jira Software, then try again.`);
  }
  if (!made.ok) {
    const why = [...(made.json?.errorMessages || []), ...Object.values(made.json?.errors || {})].join(' ');
    throw new Error(`Jira ${made.status} on POST /rest/api/3/project${why ? `: ${why}` : ''}`);
  }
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
      item.checks.map((c) => ({ ...c, source: 'seed', link: null })));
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
        await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_CHECKS}`, 'PUT', item.checks.map((c) => ({ ...c, source: 'seed', link: null })));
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

// Puts the 7 seeded items back to their full seeded starting state, for repeat demo takes.
// Touches only the 7 seeded PODEMO items. Per item: app properties, summary and description, status back to
// Backlog, web links not created by the seed removed, issue links not created by the seed removed when both
// ends are in PODEMO, and missing seeded links put back. Anything it cannot or will not undo is reported
// item by item, so the page never says "reset" when it was not.
export const BACKLOG = 'Backlog';
const seededGlobalIds = (item) => new Set(item.docs.map((d) => `proof-of-done-seed:${item.ref}:${d.file}`));

function expectedLinks(item, helpers) {
  return [
    ...(item.relates || []).map((h) => ({ type: 'Relates', other: helpers[h], body: (key) => ({ type: { name: 'Relates' }, inwardIssue: { key }, outwardIssue: { key: helpers[h] } }) })),
    ...(item.blockedBy || []).map((h) => ({ type: 'Blocks', other: helpers[h], body: (key) => ({ type: { name: 'Blocks' }, inwardIssue: { key: helpers[h] }, outwardIssue: { key } }) })),
  ];
}

async function resetItem(jira, item, key, helpers) {
  const problems = [];
  const changed = [];
  const step = async (what, fn) => { try { await fn(); } catch (e) { problems.push(`${key}: could not ${what} (${String(e?.message || e)})`); } };

  await step('reset its Proof of Done data', async () => {
    await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_REQUIREMENTS}`, 'PUT', {});
    await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_CHECKS}`, 'PUT', item.checks.map((c) => ({ ...c, source: 'seed', link: null })));
    await jira.must(`/rest/api/3/issue/${key}/properties/${PROP_OVERRIDE}`, 'PUT', {});
  });

  let issue = null;
  await step('read the work item', async () => {
    issue = await jira.must(`/rest/api/3/issue/${key}?fields=summary,status,issuelinks,attachment`);
  });
  if (!issue) return { problems, changed };

  await step('restore the summary and description', async () => {
    await jira.must(`/rest/api/3/issue/${key}`, 'PUT', { fields: { summary: item.summary, description: descriptionFor(item) } });
  });

  // Web links: remove the ones the seed did not create, then put the seeded ones back.
  await step('reset its web links', async () => {
    const keep = seededGlobalIds(item);
    const links = (await jira.must(`/rest/api/3/issue/${key}/remotelink`)) || [];
    for (const l of links) {
      if (keep.has(l.globalId)) continue;
      await jira.must(`/rest/api/3/issue/${key}/remotelink/${l.id}`, 'DELETE');
      const label = l.application?.type === 'com.atlassian.confluence' && isPlaceholderTitle(l) ? 'a Confluence page link' : `link "${l.object?.title || l.object?.url || l.id}"`;
      changed.push(`${key}: removed ${label}`);
    }
    await upsertDocLinks(jira, key, item);
  });

  // Issue links: an extra link is removed only when the other end is also in PODEMO, so no other
  // project's work item is ever changed. Links to other projects are reported instead.
  await step('reset its issue links', async () => {
    const expected = expectedLinks(item, helpers);
    const found = new Set();
    for (const l of issue.fields?.issuelinks || []) {
      const other = (l.outwardIssue || l.inwardIssue)?.key;
      const match = expected.find((e) => e.type === l.type?.name && e.other === other);
      const sig = match ? `${match.type}:${match.other}` : null;
      if (sig && !found.has(sig)) { found.add(sig); continue; }
      if (String(other || '').startsWith(`${PROJECT_KEY}-`)) {
        await jira.must(`/rest/api/3/issueLink/${l.id}`, 'DELETE');
        changed.push(`${key}: removed issue link to ${other}`);
      } else {
        problems.push(`${key}: has a link to ${other} in another project. Proof of Done does not change other projects, so remove that link by hand.`);
      }
    }
    for (const e of expected) {
      if (found.has(`${e.type}:${e.other}`)) continue;
      await jira.must('/rest/api/3/issueLink', 'POST', e.body(key));
      changed.push(`${key}: put back ${e.type} link to ${e.other}`);
    }
  });

  const attachments = issue.fields?.attachment || [];
  if (attachments.length) {
    problems.push(`${key}: has ${attachments.length === 1 ? 'an attachment' : `${attachments.length} attachments`} (${attachments.map((a) => a.filename).join(', ')}). Reset does not delete files. Remove ${attachments.length === 1 ? 'it' : 'them'} by hand for a clean start.`);
  }

  // Status last, so a failed step above is still reported against the right state.
  await step(`move it back to ${BACKLOG}`, async () => {
    if (issue.fields?.status?.name === BACKLOG) return;
    const t = await jira.must(`/rest/api/3/issue/${key}/transitions`);
    // By name first; on sites where the status has another name, the first "to do" status.
    const back = (t.transitions || []).find((x) => x.to?.name === BACKLOG) || (t.transitions || []).find((x) => x.to?.statusCategory?.key === 'new');
    if (!back) throw new Error(`no transition to ${BACKLOG} from ${issue.fields?.status?.name}`);
    await jira.must(`/rest/api/3/issue/${key}/transitions`, 'POST', { transition: { id: back.id } });
    changed.push(`${key}: moved from ${issue.fields?.status?.name} to ${BACKLOG}`);
  });
  return { problems, changed };
}

// Helpers are not seeded items, so reset never changes them. It checks they still set up the scenario.
async function helperProblems(jira, helpers) {
  const out = [];
  for (const [ref, h] of Object.entries(HELPERS)) {
    const key = helpers[ref];
    if (!key) continue;
    const r = await jira.call(`/rest/api/3/issue/${key}?fields=status`);
    if (!r.ok) { out.push(`${key} (${h.summary}) could not be read.`); continue; }
    const done = r.json?.fields?.status?.statusCategory?.key === 'done';
    if (h.resolve && !done) out.push(`${key} (${h.summary}) should be Done for the demo. Move it to Done by hand.`);
    if (!h.resolve && done) out.push(`${key} (${h.summary}) should be open for the demo. Move it back to ${BACKLOG} by hand.`);
  }
  return out;
}

export async function resetDemo({ requester }) {
  const jira = client(requester);
  const prop = await jira.call(`/rest/api/3/project/${PROJECT_KEY}/properties/${PROJECT_PROP}`);
  if (!prop.ok || !prop.json?.value?.complete) throw new SeedBlockedError('No complete demo data found. Create the demo data first.');
  const { items, helpers } = prop.json.value;
  const seeded = ITEMS.filter((item) => String(items[item.ref] || '').startsWith(`${PROJECT_KEY}-`));
  const results = await Promise.all(seeded.map((item) => resetItem(jira, item, items[item.ref], helpers)));
  const problems = [...results.flatMap((r) => r.problems), ...(await helperProblems(jira, helpers))];
  const changed = results.flatMap((r) => r.changed);
  return { status: problems.length ? 'partial' : 'reset', items, problems, changed };
}
