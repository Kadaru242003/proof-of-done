// Attach, check and remove the Done gate on one project's workflow at a time.
// Safeguards (spec 3, extended Dec 1 to any eligible project): only a company-managed project whose workflow
// scheme and workflow belong to that project alone, one workflow for all work types, idempotent, and a
// before/after snapshot proving no other workflow changed. Which projects have the gate is read live from
// their workflows; nothing about it is stored.
import { hashOf } from './canonical';
import { PROJECT_KEY } from './seedPlan';

const DEMO_KEY = PROJECT_KEY;

export const GATE_MODULE = 'pod-done-gate';
const RULE_KEY = 'forge:expression-validator';
const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };

export const gateKeyFor = (appId, environmentId) => {
  if (!/^[\w-]+$/.test(String(appId || '')) || !/^[\w-]+$/.test(String(environmentId || ''))) throw new Error('Missing app or environment id.');
  return `ari:cloud:ecosystem::extension/${appId}/${environmentId}/static/${GATE_MODULE}`;
};

// Fallback: the gate's extension key is the setup page's own key with the module name swapped.
// It includes the environment, so development and production each get the right value.
export function gateKeyFrom(localId) {
  const m = String(localId || '').match(/^(ari:cloud:ecosystem::extension\/[^/]+\/[^/]+\/static\/)[^/]+$/);
  if (!m) throw new Error('Could not work out the gate extension key from this page.');
  return m[1] + GATE_MODULE;
}

async function call(requester, path, method = 'GET', body) {
  const res = await requester(path, { method, headers: JSON_HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { ok: res.ok, status: res.status, json, text };
}
async function must(requester, path, method, body) {
  const r = await call(requester, path, method, body);
  if (!r.ok) {
    const why = [...(r.json?.errorMessages || []), ...Object.values(r.json?.errors || {})].join(' ');
    throw new Error(`Jira ${r.status} on ${method || 'GET'} ${path.split('?')[0]}${why ? `: ${why}` : ''}`);
  }
  return r.json;
}

const isOurs = (v, gateKey) => v?.ruleKey === RULE_KEY && v?.parameters?.key === gateKey;

export const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,19}$/;

// Reads a project's scheme and workflow and decides whether it is safe to change.
// category (when not safe): needs-demo, not-found, no-scheme, per-type, shared-scheme, shared-workflow, no-done.
export async function inspectGate(requester, gateKey, projectKey = DEMO_KEY) {
  if (!PROJECT_KEY_RE.test(String(projectKey))) return { safe: false, category: 'not-found', reason: 'Invalid project key.' };
  const p = await call(requester, `/rest/api/3/project/${projectKey}`);
  if (p.status === 404) {
    return projectKey === DEMO_KEY
      ? { safe: false, category: 'needs-demo', needsDemo: true, reason: 'Create the demo data first, then attach the gate.' }
      : { safe: false, category: 'not-found', reason: `Project ${projectKey} was not found.` };
  }
  if (!p.ok) throw new Error(`Jira ${p.status} looking up project ${projectKey}`);
  const project = p.json;
  const ws = await must(requester, `/rest/api/3/workflowscheme/project?projectId=${project.id}`);
  const scheme = ws?.values?.[0]?.workflowScheme;
  if (!scheme) return { safe: false, category: 'no-scheme', reason: `No workflow scheme found for ${projectKey}.` };
  if (scheme.issueTypeMappings && Object.keys(scheme.issueTypeMappings).length) {
    return { safe: false, category: 'per-type', reason: `${projectKey} uses different workflows per work type. Attach the gate by hand instead.` };
  }
  const users = await must(requester, `/rest/api/3/workflowscheme/${scheme.id}/projectUsages`);
  const projectIds = (users?.projects?.values || []).map((p) => String(p.id));
  if (projectIds.some((id) => id !== String(project.id))) {
    return { safe: false, category: 'shared-scheme', reason: `${projectKey}'s workflow scheme "${scheme.name}" is shared with other projects, so setup will not change it.` };
  }
  const bulk = await must(requester, '/rest/api/3/workflows', 'POST', { workflowNames: [scheme.defaultWorkflow] });
  const workflow = bulk?.workflows?.[0];
  if (!workflow) return { safe: false, category: 'no-scheme', reason: `Workflow "${scheme.defaultWorkflow}" not found.` };
  const schemes = await must(requester, `/rest/api/3/workflow/${workflow.id}/workflowSchemes`);
  const schemeIds = (schemes?.workflowSchemes?.values || []).map((s) => String(s.id));
  if (schemeIds.some((id) => id !== String(scheme.id))) {
    return { safe: false, category: 'shared-workflow', reason: `Workflow "${workflow.name}" is used by other workflow schemes, so setup will not change it.` };
  }
  const doneRefs = new Set((bulk.statuses || []).filter((s) => s.statusCategory === 'DONE').map((s) => s.statusReference));
  const doneTransitions = (workflow.transitions || []).filter((t) => t.type !== 'INITIAL' && doneRefs.has(t.toStatusReference));
  if (!doneTransitions.length) return { safe: false, category: 'no-done', reason: `No transition into a Done status in "${workflow.name}".` };
  const attached = doneTransitions.every((t) => (t.validators || []).some((v) => isOurs(v, gateKey)));
  return { safe: true, attached, project, scheme, workflow, statuses: bulk.statuses, doneTransitions: doneTransitions.map((t) => t.name) };
}

async function writeWorkflow(requester, info, workflow) {
  return must(requester, '/rest/api/3/workflows/update', 'POST', { statuses: info.statuses, workflows: [workflow] });
}

export async function attachGate(requester, gateKey, projectKey = DEMO_KEY) {
  const info = await inspectGate(requester, gateKey, projectKey);
  if (!info.safe) return { status: 'blocked', reason: info.reason };
  if (info.attached) return { status: 'already-attached', transitions: info.doneTransitions };
  const doneRefs = new Set(info.statuses.filter((s) => s.statusCategory === 'DONE').map((s) => s.statusReference));
  const workflow = JSON.parse(JSON.stringify(info.workflow));
  for (const t of workflow.transitions) {
    if (t.type === 'INITIAL' || !doneRefs.has(t.toStatusReference)) continue;
    if ((t.validators || []).some((v) => isOurs(v, gateKey))) continue;
    t.validators = [...(t.validators || []), { ruleKey: RULE_KEY, parameters: { key: gateKey, config: '' } }];
  }
  await writeWorkflow(requester, info, workflow);
  return { status: 'attached', transitions: info.doneTransitions };
}

export async function removeGate(requester, gateKey, projectKey = DEMO_KEY) {
  const info = await inspectGate(requester, gateKey, projectKey);
  if (!info.safe) return { status: 'blocked', reason: info.reason };
  const workflow = JSON.parse(JSON.stringify(info.workflow));
  let removed = 0;
  for (const t of workflow.transitions) {
    const before = (t.validators || []).length;
    t.validators = (t.validators || []).filter((v) => !isOurs(v, gateKey));
    removed += before - t.validators.length;
  }
  if (!removed) return { status: 'not-attached' };
  await writeWorkflow(requester, info, workflow);
  return { status: 'removed', removed };
}

// Some built-in workflows (seen: "Builds Workflow", "jira") return new random rule ids on every
// read, so rule ids are left out of the fingerprint. Transition ids and rule contents stay in.
const withoutRuleIds = (x) => (Array.isArray(x) ? x.map(withoutRuleIds)
  : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'id').map(([k, v]) => [k, withoutRuleIds(v)]))
    : x);

// Fingerprint of every workflow's rules except the target project's. Compare before and after any change.
export async function otherWorkflowsSnapshot(requester, excludeWorkflowId) {
  const rules = [];
  let startAt = 0;
  for (let page = 0; page < 50; page++) {
    const r = await must(requester, `/rest/api/3/workflows/search?expand=values.transitions&maxResults=50&startAt=${startAt}`);
    for (const w of r.values || []) {
      if (w.id === excludeWorkflowId) continue;
      rules.push({
        id: w.id,
        transitions: (w.transitions || []).map((t) => ({ id: t.id, validators: withoutRuleIds(t.validators || []), conditions: withoutRuleIds(t.conditions || null), actions: withoutRuleIds(t.actions || []) })),
      });
    }
    if (r.isLast !== false || !(r.values || []).length) break;
    startAt += r.values.length;
  }
  rules.sort((a, b) => a.id.localeCompare(b.id));
  return { count: rules.length, hash: hashOf(rules) };
}

// Runs attach or remove with the before/after safety check around it.
export async function withSafetyCheck(requester, gateKey, action, projectKey = DEMO_KEY) {
  const info = await inspectGate(requester, gateKey, projectKey);
  const exclude = info.safe ? info.workflow.id : null;
  const before = await otherWorkflowsSnapshot(requester, exclude);
  const result = action === 'remove' ? await removeGate(requester, gateKey, projectKey) : await attachGate(requester, gateKey, projectKey);
  const after = await otherWorkflowsSnapshot(requester, exclude);
  const unchanged = before.hash === after.hash && before.count === after.count;
  return { ...result, safety: { otherWorkflowsChecked: after.count, unchanged } };
}

// Every project, sorted into the ones the gate can be attached to and a count of the rest by reason.
// Read live; team-managed projects are skipped without extra calls. At most MAX_PROJECTS are checked.
export const MAX_PROJECTS = 100;
async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}
export async function listGateProjects(requester, gateKey) {
  const projects = [];
  let startAt = 0;
  let more = false;
  for (let page = 0; page < 10; page++) {
    const r = await must(requester, `/rest/api/3/project/search?startAt=${startAt}&maxResults=50&orderBy=key`);
    projects.push(...(r.values || []));
    more = r.isLast === false && (r.values || []).length > 0;
    if (!more || projects.length >= MAX_PROJECTS) break;
    startAt += r.values.length;
  }
  const truncated = projects.length > MAX_PROJECTS || more;
  const checked = projects.slice(0, MAX_PROJECTS);
  // The demo project is always checked, even on a site with more projects than the list shows.
  if (!checked.some((p) => p.key === DEMO_KEY)) {
    try {
      const p = await must(requester, `/rest/api/3/project/${DEMO_KEY}`);
      if (p?.key === DEMO_KEY) checked.unshift({ key: p.key, name: p.name || p.key, style: p.style || 'classic' });
    } catch { /* not created yet */ }
  }
  const unavailable = { teamManaged: 0, shared: 0, perType: 0, other: 0 };
  const available = [];
  const results = await inBatches(checked.filter((p) => p.style !== 'next-gen'), 6, async (p) => {
    try { return { p, info: await inspectGate(requester, gateKey, p.key) }; } catch (e) { return { p, info: { safe: false, category: 'error' } }; }
  });
  unavailable.teamManaged = checked.filter((p) => p.style === 'next-gen').length;
  for (const { p, info } of results) {
    if (info.safe) {
      available.push({ key: p.key, name: p.name, attached: Boolean(info.attached), transitions: info.doneTransitions, workflow: info.workflow?.name || null });
    } else if (info.category === 'shared-scheme' || info.category === 'shared-workflow') unavailable.shared += 1;
    else if (info.category === 'per-type') unavailable.perType += 1;
    else unavailable.other += 1;
  }
  // The demo project first, then by key.
  available.sort((a, b) => (a.key === DEMO_KEY ? -1 : b.key === DEMO_KEY ? 1 : a.key.localeCompare(b.key)));
  return { available, unavailable, demoExists: checked.some((p) => p.key === DEMO_KEY), truncated };
}
