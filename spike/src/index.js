import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { buildSnapshot } from './snapshot';

const resolver = new Resolver();

const adf = (...paragraphs) => ({
  type: 'doc',
  version: 1,
  content: paragraphs.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
});

async function call(asWho, path, method = 'GET', body) {
  const client = asWho === 'user' ? api.asUser() : api.asApp();
  const isWiki = String(path).startsWith('/wiki');
  const opts = { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = isWiki ? await client.requestConfluence(path, opts) : await client.requestJira(path, opts);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 300) }; }
  return { ok: res.ok, status: res.status, json };
}

// Panel: current state for an issue.
resolver.define('getState', async ({ payload }) => {
  const { issueKey } = payload;
  const [stored, current] = await Promise.all([kvs.get(`verdict:${issueKey}`), buildSnapshot(issueKey)]);
  return { stored: stored || null, currentHash: current.hash, upToDate: Boolean(stored && stored.hash === current.hash) };
});

// Panel (spike stub): store a verdict against the current evidence hash.
resolver.define('storeVerdict', async ({ payload }) => {
  const { issueKey, status, reason } = payload;
  const { hash } = await buildSnapshot(issueKey);
  const prev = await kvs.get(`verdict:${issueKey}`);
  if (prev && prev.hash === hash && prev.status === status && !prev.override) {
    return { unchanged: true, stored: prev }; // same evidence, same verdict: nothing to recompute
  }
  const verdict = { status, reason: reason || null, hash, computedAt: new Date().toISOString(), override: null };
  await kvs.set(`verdict:${issueKey}`, verdict);
  return { unchanged: false, stored: verdict };
});

// Panel: human override with a written reason, recorded on the issue.
resolver.define('override', async ({ payload, context }) => {
  const { issueKey, reason } = payload;
  if (!reason || reason.trim().length < 10) return { error: 'Write a reason of at least 10 characters.' };
  const stored = await kvs.get(`verdict:${issueKey}`);
  if (!stored) return { error: 'Run the check first.' };
  const override = { by: context.accountId, reason: reason.trim(), at: new Date().toISOString() };
  // The comment changes the evidence, so record it first, then re-hash.
  const c = await call('app', route`/rest/api/3/issue/${issueKey}/comment`, 'POST', {
    body: adf(`Proof of Done override: ${override.reason}`),
  });
  const { hash } = await buildSnapshot(issueKey);
  const updated = { ...stored, hash, override };
  await kvs.set(`verdict:${issueKey}`, updated);
  await kvs.set(`audit:${issueKey}:${Date.now()}`, { type: 'override', ...override });
  return { stored: updated, commentStatus: c.status };
});

// C6: seed one scenario. Confluence page + issue with criteria + comment + remote link + linked issue.
resolver.define('seed', async ({ payload }) => {
  const { projectKey, spaceKey } = payload;
  const log = [];
  // Confluence: try v2 and v1, as app and as user, and log the error body, so the spike shows what works.
  let page = null;
  for (const who of ['app']) {
    const v2 = await call(who, route`/wiki/api/v2/spaces?keys=${spaceKey}`);
    log.push({ step: `find space v2 as ${who}`, status: v2.status, error: v2.ok ? null : v2.json });
    const v1 = await call(who, route`/wiki/rest/api/space/${spaceKey}`);
    log.push({ step: `find space v1 as ${who}`, status: v1.status, error: v1.ok ? null : v1.json });
    const cs = await call(who, route`/wiki/rest/api/content?spaceKey=${spaceKey}&limit=1`);
    log.push({ step: `list content v1 as ${who}`, status: cs.status, error: cs.ok ? null : cs.json });
    const spaceId = v2.json?.results?.[0]?.id || v1.json?.id;
    if (!spaceId) continue;
    const p = await call(who, route`/wiki/api/v2/pages`, 'POST', {
      spaceId: String(spaceId), status: 'current', title: `Proof of Done spike page ${Date.now()}`,
      body: { representation: 'storage', value: '<p>API docs for the export endpoint (spike seed).</p>' },
    });
    log.push({ step: `create page as ${who}`, status: p.status, error: p.ok ? null : p.json });
    if (p.ok) { page = { id: p.json.id, url: p.json._links?.base ? p.json._links.base + p.json._links.webui : null }; break; }
  }
  const main = await call('app', route`/rest/api/3/issue`, 'POST', {
    fields: {
      project: { key: projectKey }, issuetype: { name: 'Task' },
      summary: 'Spike: export endpoint',
      description: adf('Acceptance criteria:', '1. Docs updated', '2. Load test passes', '3. No open blocker bugs'),
    },
  });
  log.push({ step: 'create issue', status: main.status, error: main.ok ? null : main.json });
  const key = main.json?.key;
  if (key) {
    const c = await call('app', route`/rest/api/3/issue/${key}/comment`, 'POST', { body: adf('Agent update: all done, ready to close.') });
    log.push({ step: 'comment', status: c.status });
    if (page?.url) {
      const r = await call('app', route`/rest/api/3/issue/${key}/remotelink`, 'POST', { object: { url: page.url, title: 'API docs (spike)' } });
      log.push({ step: 'remote link', status: r.status });
    }
    const other = await call('app', route`/rest/api/3/issue`, 'POST', {
      fields: { project: { key: projectKey }, issuetype: { name: 'Task' }, summary: 'Spike: load test for export endpoint' },
    });
    log.push({ step: 'create linked issue', status: other.status });
    if (other.json?.key) {
      const l = await call('app', route`/rest/api/3/issueLink`, 'POST', {
        type: { name: 'Relates' }, inwardIssue: { key }, outwardIssue: { key: other.json.key },
      });
      log.push({ step: 'link issues', status: l.status });
    }
  }
  console.log(JSON.stringify({ evt: 'seed', projectKey, spaceKey, log }));
  return { key, page, log };
});

// C3: can we create a company-managed project and read its workflow scheme?
resolver.define('createProject', async ({ payload, context }) => {
  const { key } = payload;
  const log = [];
  for (const who of ['app']) {
    const p = await call(who, route`/rest/api/3/project`, 'POST', {
      key, name: 'Proof of Done Demo', projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
      leadAccountId: context.accountId,
    });
    log.push({ step: `create project as ${who}`, status: p.status, error: p.ok ? null : p.json });
    if (p.ok) {
      const ws = await call(who, route`/rest/api/3/workflowscheme/project?projectId=${String(p.json.id)}`);
      log.push({ step: 'read workflow scheme', status: ws.status, scheme: ws.json?.values?.[0]?.workflowScheme?.name || null });
      break;
    }
  }
  console.log(JSON.stringify({ evt: 'createProject', key, log }));
  return { log };
});

export const handler = resolver.getDefinitions();
