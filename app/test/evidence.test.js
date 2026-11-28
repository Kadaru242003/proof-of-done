import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { extractEvidence, buildSnapshot, startedAtOf } from '../src/core/evidence';
import { parseCriteria } from '../src/core/criteria';

const load = () => JSON.parse(readFileSync(new URL('./fixtures/pod-1.json', import.meta.url), 'utf8'));
const requirements = (criteria) => ({
  [criteria[0].id]: { type: 'linkedDoc', titleContains: 'Export API' },
  [criteria[1].id]: { type: 'checkRecorded', name: 'Load test' },
  [criteria[2].id]: { type: 'noOpenBlocker' },
});
const build = (fx) => {
  const criteria = parseCriteria(fx.issue.fields.description);
  const reqs = requirements(criteria);
  const evidence = extractEvidence({ ...fx, requirements: reqs });
  return { criteria, evidence, ...buildSnapshot({ issueKey: fx.issue.key, criteria, requirements: reqs, evidence }) };
};

describe('extractEvidence on the POD-1 fixture', () => {
  const { evidence, criteria } = build(load());

  it('parses the three criteria', () => {
    expect(criteria.map((c) => c.text)).toEqual(['Docs updated', 'Load test passes', 'No open blocker bugs']);
  });

  it('labels link sources honestly: Confluence only when Jira says so', () => {
    expect(evidence.remoteLinks.map((r) => [r.title, r.source, r.domain])).toEqual([
      ['Export API runbook', 'confluence', 'demo.atlassian.net'],
      ['Export API docs', 'web', 'github.com'],
    ]);
  });

  it('records issue links with direction and the other item state', () => {
    const blocker = evidence.issueLinks.find((l) => l.type === 'Blocks');
    expect(blocker).toMatchObject({ relation: 'is blocked by', otherKey: 'POD-10', otherType: 'Bug', otherStatusCategory: 'indeterminate' });
  });

  it('records attachments and check records in time order', () => {
    expect(evidence.attachments).toEqual([{ id: '20001', filename: 'load-test-report.pdf' }]);
    expect(evidence.checks.map((c) => c.result)).toEqual(['PASS', 'FAIL']);
  });

  it('finds the first time the item entered In Progress', () => {
    expect(evidence.startedAt).toBe('2026-11-28T03:55:14.242-0500');
  });

  it('never uses comments as evidence', () => {
    expect(JSON.stringify(evidence)).not.toContain('ready to close');
  });
});

describe('snapshot hash', () => {
  it('is identical across two builds of the same data', () => {
    expect(build(load()).hash).toBe(build(load()).hash);
  });

  it('ignores the order Jira returns links and attachments in', () => {
    const fx = load();
    fx.remotelinks.reverse();
    fx.issue.fields.issuelinks.reverse();
    fx.checkRecords.reverse();
    expect(build(fx).hash).toBe(build(load()).hash);
  });

  it('ignores status changes and new comments', () => {
    const fx = load();
    fx.issue.fields.status = { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } };
    fx.issue.fields.comment.comments.push({ id: '99999', body: { type: 'doc', version: 1, content: [] } });
    expect(build(fx).hash).toBe(build(load()).hash);
  });

  it('changes when evidence changes', () => {
    const fx = load();
    fx.remotelinks.push({ id: 30003, object: { url: 'https://example.com/x', title: 'New doc' } });
    expect(build(fx).hash).not.toBe(build(load()).hash);
    const fx2 = load();
    fx2.checkRecords.push({ name: 'Load test', result: 'PASS', at: '2026-11-28T09:20:00.000Z', by: 'user-1' });
    expect(build(fx2).hash).not.toBe(build(load()).hash);
    const fx3 = load();
    fx3.issue.fields.issuelinks[1].inwardIssue.fields.status.statusCategory.key = 'done';
    expect(build(fx3).hash).not.toBe(build(load()).hash);
  });

  it('changes when the criteria text changes', () => {
    const fx = load();
    fx.issue.fields.description.content[1].content[0].text = '1. Docs updated and reviewed';
    expect(build(fx).hash).not.toBe(build(load()).hash);
  });
});

describe('startedAtOf', () => {
  it('returns null when the item never entered In Progress', () => {
    expect(startedAtOf({ values: [] }, {})).toBeNull();
  });
});
