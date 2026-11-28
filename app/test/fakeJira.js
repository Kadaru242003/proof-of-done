// In-memory Jira, just enough for the seed. Records every call.
export function makeFakeJira({ existingProjects = {}, projectProps = {}, failOnIssueNumber = null, reservedKeys = [], reservedNames = [] } = {}) {
  const db = { projects: { ...existingProjects }, projectProps: { ...projectProps }, issues: {}, issueProps: {}, remote: {}, links: [], comments: {}, counters: {} };
  const calls = [];
  let created = 0;
  const reply = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
  // Some Jira endpoints answer with plain text, not JSON (validProjectName does, checked on a real site Nov 28).
  const replyText = (status, text) => ({ ok: status < 300, status, text: async () => text });
  const usedNames = () => new Set([...reservedNames, ...Object.values(db.projects).map((p) => p.name)]);

  const requester = async (path, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    let m;
    if ((m = path.match(/^\/rest\/api\/3\/projectvalidate\/key\?key=([A-Z]+)$/))) {
      const taken = db.projects[m[1]] || reservedKeys.includes(m[1]);
      return reply(200, { errorMessages: [], errors: taken ? { projectKey: "Project 'Old' uses this project key." } : {} });
    }
    if ((m = path.match(/^\/rest\/api\/3\/projectvalidate\/validProjectName\?name=(.+)$/))) {
      const base = decodeURIComponent(m[1]);
      const used = usedNames();
      let name = base; let n = 1;
      while (used.has(name)) { n += 1; name = `${base} ${n}`; }
      return replyText(200, name);
    }
    if ((m = path.match(/^\/rest\/api\/3\/project\/([A-Z]+)\/properties\/(.+)$/))) {
      const k = `${m[1]}:${m[2]}`;
      if (method === 'PUT') { db.projectProps[k] = body; return reply(200, {}); }
      return k in db.projectProps ? reply(200, { key: m[2], value: db.projectProps[k] }) : reply(404, {});
    }
    if ((m = path.match(/^\/rest\/api\/3\/project\/([A-Z]+)$/))) {
      if (!db.projects[m[1]]) return reply(404, {});
      if (method === 'PUT') {
        if (usedNames().has(body.name)) return reply(400, { errors: { projectName: 'taken' } });
        db.projects[m[1]].name = body.name;
      }
      return reply(200, db.projects[m[1]]);
    }
    if (path === '/rest/api/3/project' && method === 'POST') {
      if (db.projects[body.key] || reservedKeys.includes(body.key)) return reply(400, { errorMessages: [], errors: { projectKey: 'taken' } });
      if (usedNames().has(body.name)) return reply(400, { errorMessages: [], errors: { projectName: 'A project with that name already exists.' } });
      db.projects[body.key] = { key: body.key, name: body.name, id: String(10000 + Object.keys(db.projects).length) };
      return reply(201, db.projects[body.key]);
    }
    if (path === '/rest/api/3/issue' && method === 'POST') {
      created += 1;
      if (failOnIssueNumber && created === failOnIssueNumber) return reply(500, { errorMessages: ['boom'] });
      const p = body.fields.project.key;
      db.counters[p] = (db.counters[p] || 0) + 1;
      const key = `${p}-${db.counters[p]}`;
      db.issues[key] = { key, fields: body.fields, status: 'To Do' };
      return reply(201, { key });
    }
    if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)$/)) && method === 'PUT') {
      Object.assign(db.issues[m[1]].fields, body.fields);
      return reply(204);
    }
    if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/transitions$/))) {
      if (method === 'GET') return reply(200, { transitions: [{ id: '11', to: { statusCategory: { key: 'new' } } }, { id: '41', to: { statusCategory: { key: 'done' } } }] });
      db.issues[m[1]].status = body.transition.id === '41' ? 'Done' : 'To Do';
      return reply(204);
    }
    if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/remotelink$/))) {
      const list = (db.remote[m[1]] ||= []);
      const i = body.globalId ? list.findIndex((x) => x.globalId === body.globalId) : -1;
      if (i >= 0) list[i] = body; else list.push(body);
      return reply(i >= 0 ? 200 : 201, { id: 1 });
    }
    if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/properties\/(.+)$/))) {
      db.issueProps[`${m[1]}:${m[2]}`] = body;
      return reply(200, {});
    }
    if ((m = path.match(/^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/comment$/))) {
      (db.comments[m[1]] ||= []).push(body);
      return reply(201, { id: '1' });
    }
    if (path === '/rest/api/3/issueLink' && method === 'POST') {
      db.links.push(body);
      return reply(201);
    }
    return reply(404, { path });
  };
  return { requester, db, calls };
}

export function makeLock() {
  let held = false;
  return {
    acquire: async () => { if (held) return false; held = true; return true; },
    release: async () => { held = false; },
    hold: () => { held = true; },
  };
}
