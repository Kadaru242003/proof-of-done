// Attach, check and remove the Done gate on PODEMO's workflow, and nowhere else.
// Safeguards (spec 3): PODEMO only, stop if its scheme or workflow is shared, idempotent,
// and a before/after snapshot proving no other workflow changed.
import { hashOf } from './canonical';
import { PROJECT_KEY } from './seedPlan';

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

// Reads PODEMO's scheme and workflow and decides whether it is safe to change.
export async function inspectGate(requester, gateKey) {
  const p = await call(requester, `/rest/api/3/project/${PROJECT_KEY}`);
  if (p.status === 404) return { safe: false, needsDemo: true, reason: 'Create the demo data first, then attach the gate.' };
  if (!p.ok) throw new Error(`Jira ${p.status} looking up project ${PROJECT_KEY}`);
  const project = p.json;
  const ws = await must(requester, `/rest/api/3/workflowscheme/project?projectId=${project.id}`);
  const scheme = ws?.values?.[0]?.workflowScheme;
  if (!scheme) return { safe: false, reason: `No workflow scheme found for ${PROJECT_KEY}.` };
  if (scheme.issueTypeMappings && Object.keys(scheme.issueTypeMappings).length) {
    return { safe: false, reason: `${PROJECT_KEY} uses different workflows per work type. Attach the gate by hand instead.` };
  }
  const users = await must(requester, `/rest/api/3/workflowscheme/${scheme.id}/projectUsages`);
  const projectIds = (users?.projects?.values || []).map((p) => String(p.id));
  if (projectIds.some((id) => id !== String(project.id))) {
    return { safe: false, reason: `${PROJECT_KEY}'s workflow scheme "${scheme.name}" is shared with other projects, so setup will not change it.` };
  }
  const bulk = await must(requester, '/rest/api/3/workflows', 'POST', { workflowNames: [scheme.defaultWorkflow] });
  const workflow = bulk?.workflows?.[0];
  if (!workflow) return { safe: false, reason: `Workflow "${scheme.defaultWorkflow}" not found.` };
  const schemes = await must(requester, `/rest/api/3/workflow/${workflow.id}/workflowSchemes`);
  const schemeIds = (schemes?.workflowSchemes?.values || []).map((s) => String(s.id));
  if (schemeIds.some((id) => id !== String(scheme.id))) {
    return { safe: false, reason: `Workflow "${workflow.name}" is used by other workflow schemes, so setup will not change it.` };
  }
  const doneRefs = new Set((bulk.statuses || []).filter((s) => s.statusCategory === 'DONE').map((s) => s.statusReference));
  const doneTransitions = (workflow.transitions || []).filter((t) => t.type !== 'INITIAL' && doneRefs.has(t.toStatusReference));
  if (!doneTransitions.length) return { safe: false, reason: `No transition into a Done status in "${workflow.name}".` };
  const attached = doneTransitions.every((t) => (t.validators || []).some((v) => isOurs(v, gateKey)));
  return { safe: true, attached, project, scheme, workflow, statuses: bulk.statuses, doneTransitions: doneTransitions.map((t) => t.name) };
}

async function writeWorkflow(requester, info, workflow) {
  return must(requester, '/rest/api/3/workflows/update', 'POST', { statuses: info.statuses, workflows: [workflow] });
}

export async function attachGate(requester, gateKey) {
  const info = await inspectGate(requester, gateKey);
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

export async function removeGate(requester, gateKey) {
  const info = await inspectGate(requester, gateKey);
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

// Fingerprint of every workflow's rules except PODEMO's. Compare before and after any change.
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
export async function withSafetyCheck(requester, gateKey, action) {
  const info = await inspectGate(requester, gateKey);
  const exclude = info.safe ? info.workflow.id : null;
  const before = await otherWorkflowsSnapshot(requester, exclude);
  const result = action === 'remove' ? await removeGate(requester, gateKey) : await attachGate(requester, gateKey);
  const after = await otherWorkflowsSnapshot(requester, exclude);
  const unchanged = before.hash === after.hash && before.count === after.count;
  return { ...result, safety: { otherWorkflowsChecked: after.count, unchanged } };
}
