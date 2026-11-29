import { describe, it, expect } from 'vitest';
import { recomputeForEvent, touchedBy } from '../src/core/recompute';

// Issues by key with links and whether requirements were accepted. id = '1' + number.
function site(issues) {
  const byId = Object.fromEntries(Object.keys(issues).map((k) => [`1${k.split('-')[1]}`, k]));
  const calls = [];
  const requester = async (path) => {
    calls.push(path);
    const m = path.match(/^\/rest\/api\/3\/issue\/([^?]+)\?/);
    const key = m && (issues[m[1]] ? m[1] : byId[m[1]]);
    if (!key) return { ok: false, status: 404, json: async () => ({}) };
    const i = issues[key];
    return { ok: true, status: 200, json: async () => ({
      key, fields: { issuelinks: (i.links || []).map((o) => ({ outwardIssue: { key: o } })) },
      properties: i.req ? { 'proof-of-done-requirements': { c1: { type: 'noOpenBlocker' } } } : {},
    }) };
  };
  const fresh = async (key) => ({ record: { verdict: `v-${key}` } });
  return { d: { requester, verdicts: {} }, fresh, calls };
}

describe('touchedBy', () => {
  it('reads issue and link events', () => {
    expect(touchedBy({ eventType: 'avi:jira:updated:issue', issue: { id: '15', key: 'PODEMO-5' } })).toEqual(['PODEMO-5']);
    expect(touchedBy({ eventType: 'avi:jira:created:issuelink', issueLink: { sourceIssueId: 12, destinationIssueId: 17 } })).toEqual(['12', '17']);
    expect(touchedBy({ eventType: 'avi:jira:deleted:issuelink', sourceIssueId: '12', destinationIssueId: '17' })).toEqual(['12', '17']);
    expect(touchedBy({ eventType: 'something:else' })).toEqual([]);
  });
});

describe('recomputeForEvent', () => {
  it('rechecks the item when it has accepted requirements', async () => {
    const s = site({ 'PODEMO-5': { req: true } });
    const r = await recomputeForEvent({ eventType: 'avi:jira:updated:issue', issue: { key: 'PODEMO-5' } }, s.d, s.fresh);
    expect(r.recomputed).toEqual([{ key: 'PODEMO-5', verdict: 'v-PODEMO-5' }]);
  });

  it('skips items without accepted requirements', async () => {
    const s = site({ 'PLAT-1': {} });
    const r = await recomputeForEvent({ eventType: 'avi:jira:updated:issue', issue: { key: 'PLAT-1' } }, s.d, s.fresh);
    expect(r.recomputed).toEqual([]);
  });

  it('a resolved blocker rechecks the items linked to it, one hop only', async () => {
    const s = site({ 'PODEMO-2': { links: ['PODEMO-7'] }, 'PODEMO-7': { req: true, links: ['PODEMO-2', 'PODEMO-9'] }, 'PODEMO-9': { req: true } });
    const r = await recomputeForEvent({ eventType: 'avi:jira:updated:issue', issue: { key: 'PODEMO-2' } }, s.d, s.fresh);
    expect(r.recomputed.map((x) => x.key)).toEqual(['PODEMO-7']);
  });

  it('a link event rechecks both ends by id', async () => {
    const s = site({ 'PODEMO-2': {}, 'PODEMO-7': { req: true } });
    const r = await recomputeForEvent({ eventType: 'avi:jira:deleted:issuelink', issueLink: { sourceIssueId: '12', destinationIssueId: '17' } }, s.d, s.fresh);
    expect(r.recomputed.map((x) => x.key)).toEqual(['PODEMO-7']);
  });

  it('records an error for one item without stopping the others', async () => {
    const s = site({ 'PODEMO-3': { req: true, links: ['PODEMO-4'] }, 'PODEMO-4': { req: true } });
    const fresh = async (key) => { if (key === 'PODEMO-3') throw new Error('boom'); return { record: { verdict: 'ok' } }; };
    const r = await recomputeForEvent({ eventType: 'avi:jira:updated:issue', issue: { key: 'PODEMO-3' } }, s.d, fresh);
    expect(r.recomputed).toEqual([{ key: 'PODEMO-3', error: 'boom' }, { key: 'PODEMO-4', verdict: 'ok' }]);
  });
});
