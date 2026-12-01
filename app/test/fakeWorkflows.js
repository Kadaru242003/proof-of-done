// In-memory Jira workflow config, just enough for gate setup. Shapes match what the real
// endpoints returned on the dev site on Nov 28.
const clone = (x) => JSON.parse(JSON.stringify(x));

function wf(id, name, extraValidators = []) {
  return {
    id, name, version: { versionNumber: 0, id: `${id}-v` },
    statuses: [{ statusReference: 's-todo' }, { statusReference: 's-prog' }, { statusReference: 's-done' }],
    transitions: [
      { id: '1', name: 'Create', type: 'INITIAL', toStatusReference: 's-todo', validators: [] },
      { id: '11', name: 'To Do', type: 'GLOBAL', toStatusReference: 's-todo', validators: [] },
      { id: '21', name: 'In Progress', type: 'GLOBAL', toStatusReference: 's-prog', validators: [] },
      { id: '41', name: 'Done', type: 'GLOBAL', toStatusReference: 's-done', validators: clone(extraValidators) },
    ],
  };
}
const STATUSES = [
  { id: '10000', name: 'To Do', statusCategory: 'TODO', statusReference: 's-todo' },
  { id: '10001', name: 'In Progress', statusCategory: 'IN_PROGRESS', statusReference: 's-prog' },
  { id: '10002', name: 'Done', statusCategory: 'DONE', statusReference: 's-done' },
];

export function makeWorkflowJira({ schemeShared = false, workflowShared = false, perTypeMappings = false, otherValidators = [], volatileRuleIds = false, many = false } = {}) {
  const db = {
    projects: { PODEMO: { id: '10203', key: 'PODEMO' }, MOBL: { id: '10001', key: 'MOBL' } },
    schemes: {
      '10203': { id: 10203, name: 'PODEMO: Scheme', defaultWorkflow: 'PODEMO WF', issueTypeMappings: perTypeMappings ? { '10001': 'Other' } : {}, projects: schemeShared ? ['10203', '10001'] : ['10203'] },
      '10001': { id: 10001, name: 'MOBL: Scheme', defaultWorkflow: 'MOBL WF', issueTypeMappings: {}, projects: ['10001'] },
    },
    workflows: { 'wf-pod': wf('wf-pod', 'PODEMO WF'), 'wf-mobl': wf('wf-mobl', 'MOBL WF', otherValidators), 'wf-plat': wf('wf-plat', 'PLAT WF') },
    workflowSchemes: { 'wf-pod': workflowShared ? ['10203', '10001'] : ['10203'], 'wf-mobl': ['10001'], 'wf-plat': [] },
  };
  if (many) {
    // A realistic mix: one more eligible software project, one sharing MOBL's scheme, one with per-type
    // workflows, one team-managed.
    Object.assign(db.projects, {
      MP: { id: '10300', key: 'MP', name: 'Mobile Payments' },
      TD: { id: '10002', key: 'TD', name: 'Team Delta' },
      SD: { id: '10400', key: 'SD', name: 'Service Desk' },
      TM: { id: '10500', key: 'TM', name: 'Team Managed', style: 'next-gen' },
    });
    db.projects.PODEMO.name = 'Proof of Done Demo';
    db.projects.MOBL.name = 'Mobile';
    db.schemes['10001'].projects.push('10002');
    db.schemes['10300'] = { id: 10300, name: 'MP: Scheme', defaultWorkflow: 'MP WF', issueTypeMappings: {}, projects: ['10300'] };
    db.schemes['10400'] = { id: 10400, name: 'SD: Scheme', defaultWorkflow: 'SD WF', issueTypeMappings: { '10002': 'SD Other' }, projects: ['10400'] };
    db.workflows['wf-mp'] = wf('wf-mp', 'MP WF');
    db.workflowSchemes['wf-mp'] = ['10300'];
  }
  const calls = [];
  const reply = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
  const requester = async (path, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    let m;
    if (path.startsWith('/rest/api/3/project/search')) {
      const values = Object.values(db.projects).map((p) => ({ id: p.id, key: p.key, name: p.name || p.key, style: p.style || 'classic' })).sort((a, b) => a.key.localeCompare(b.key));
      return reply(200, { values, isLast: true, startAt: 0 });
    }
    if ((m = path.match(/^\/rest\/api\/3\/project\/([A-Z]+)$/))) return db.projects[m[1]] ? reply(200, db.projects[m[1]]) : reply(404, {});
    if ((m = path.match(/^\/rest\/api\/3\/workflowscheme\/project\?projectId=(\d+)$/))) {
      const s = Object.values(db.schemes).find((x) => x.projects.includes(m[1]));
      if (!s) return reply(200, { values: [] });
      const { projects, ...scheme } = s;
      return reply(200, { values: [{ projectIds: projects, workflowScheme: scheme }] });
    }
    if ((m = path.match(/^\/rest\/api\/3\/workflowscheme\/(\d+)\/projectUsages$/))) {
      return reply(200, { workflowSchemeId: m[1], projects: { values: db.schemes[m[1]].projects.map((id) => ({ id })) } });
    }
    if (path === '/rest/api/3/workflows' && method === 'POST') {
      const list = Object.values(db.workflows).filter((w) => (body.workflowNames || []).includes(w.name) || (body.workflowIds || []).includes(w.id));
      return reply(200, { statuses: clone(STATUSES), workflows: clone(list) });
    }
    if ((m = path.match(/^\/rest\/api\/3\/workflow\/([^/]+)\/workflowSchemes$/))) {
      return reply(200, { workflowSchemes: { values: (db.workflowSchemes[m[1]] || []).map((id) => ({ id })) } });
    }
    if (path === '/rest/api/3/workflows/update' && method === 'POST') {
      for (const w of body.workflows) {
        const cur = db.workflows[w.id];
        if (!cur) return reply(400, { errorMessages: ['unknown workflow'] });
        if (cur.version.versionNumber !== w.version.versionNumber) return reply(409, { errorMessages: ['stale version'] });
        db.workflows[w.id] = { ...clone(w), version: { versionNumber: cur.version.versionNumber + 1, id: cur.version.id } };
      }
      return reply(200, { workflows: body.workflows });
    }
    if ((m = path.match(/^\/rest\/api\/3\/workflows\/search\?.*startAt=(\d+)/))) {
      const all = Object.values(db.workflows);
      const start = Number(m[1]);
      const page = clone(all.slice(start, start + 2)); // small pages to exercise paging
      if (volatileRuleIds) for (const w of page) for (const t of w.transitions) for (const v of t.validators) v.id = Math.random().toString(36).slice(2);
      return reply(200, { values: page, startAt: start, isLast: start + 2 >= all.length });
    }
    return reply(404, { path });
  };
  return { requester, db, calls };
}
