import { describe, it, expect } from 'vitest';
import { evaluate, evaluateCriterion, when, nameMatches } from '../src/core/verdict';
import { ITEMS, HELPERS } from '../src/core/seedPlan';
import { suggestAll } from '../src/core/suggest';
import { checksOf } from '../src/core/evidence';

const empty = { remoteLinks: [], issueLinks: [], attachments: [], fields: {}, checks: [], startedAt: null };
const ev = (over) => ({ ...empty, ...over });

describe('evaluateCriterion', () => {
  it('linked doc: title match, case-insensitive, labels the source honestly', () => {
    const req = { type: 'linkedDoc', titleContains: 'runbook' };
    expect(evaluateCriterion(req, ev()).status).toBe('unverified');
    const r = evaluateCriterion(req, ev({ remoteLinks: [{ title: 'Export Runbook', source: 'confluence', domain: 'x.atlassian.net' }] }));
    expect(r).toMatchObject({ status: 'met', reason: 'Linked doc "Export Runbook" (Confluence page).' });
    const w = evaluateCriterion({ type: 'linkedDoc', titleContains: 'docs' }, ev({ remoteLinks: [{ title: 'Saved cards docs', source: 'web', domain: 'kadaru242003.github.io' }] }));
    expect(w.reason).toBe('Linked doc "Saved cards docs" (web link, kadaru242003.github.io).');
  });

  it('check: latest record decides; FAIL after PASS contradicts; PASS after FAIL is met', () => {
    const req = { type: 'checkRecorded', name: 'Load test' };
    const pass = { name: 'Load test', result: 'PASS', at: '2026-12-01T09:00:00.000Z' };
    const fail = { name: 'Load test', result: 'FAIL', at: '2026-12-01T11:00:00.000Z' };
    expect(evaluateCriterion(req, ev()).status).toBe('unverified');
    expect(evaluateCriterion(req, ev({ checks: checksOf([fail, pass]) }))).toMatchObject({
      status: 'contradicted',
      reason: 'Latest "Load test" check is FAIL (Dec 1, 11:00 UTC), newer than the PASS (Dec 1, 09:00 UTC).',
    });
    const fixed = { ...pass, at: '2026-12-01T12:00:00.000Z' };
    expect(evaluateCriterion(req, ev({ checks: checksOf([pass, fail, fixed]) })).status).toBe('met');
  });

  it('no open blocker: only "is blocked by" links that are not done', () => {
    const req = { type: 'noOpenBlocker' };
    const blocking = { type: 'Blocks', relation: 'is blocked by', direction: 'inward', otherKey: 'X-2', otherStatusCategory: 'indeterminate' };
    expect(evaluateCriterion(req, ev({ issueLinks: [blocking] })).status).toBe('contradicted');
    expect(evaluateCriterion(req, ev({ issueLinks: [{ ...blocking, otherStatusCategory: 'done' }] })).status).toBe('met');
    expect(evaluateCriterion(req, ev({ issueLinks: [{ ...blocking, relation: 'blocks', direction: 'outward' }] })).status).toBe('met');
    // A renamed relation still counts: the direction decides, not the text.
    expect(evaluateCriterion(req, ev({ issueLinks: [{ ...blocking, relation: 'waits on' }] })).status).toBe('contradicted');
  });

  it('linked item resolved: Done status counts, excluded resolutions do not', () => {
    const req = { type: 'linkedIssueResolved', linkType: 'Relates' };
    const link = { type: 'Relates', relation: 'relates to', otherKey: 'X-1', otherStatusCategory: 'done', otherResolution: 'Done' };
    expect(evaluateCriterion(req, ev({ issueLinks: [link] })).status).toBe('met');
    expect(evaluateCriterion(req, ev({ issueLinks: [{ ...link, otherResolution: "Won't Do" }] })).status).toBe('unverified');
    expect(evaluateCriterion(req, ev({ issueLinks: [{ ...link, otherStatusCategory: 'new' }] })).status).toBe('unverified');
    expect(evaluateCriterion(req, ev()).reason).toBe('No linked item of type "Relates".');
  });

  it('field and attachment types, and no requirement yet', () => {
    expect(evaluateCriterion({ type: 'fieldSet', fieldId: 'f1' }, ev({ fields: { f1: true } })).status).toBe('met');
    expect(evaluateCriterion({ type: 'attachment', namePattern: '*.pdf' }, ev({ attachments: [{ filename: 'r.PDF' }] })).status).toBe('met');
    expect(evaluateCriterion({ type: 'attachment', namePattern: 'report' }, ev({ attachments: [{ filename: 'Q3-Report.xlsx' }] })).status).toBe('met');
    expect(evaluateCriterion({ type: 'attachment', namePattern: '*.pdf' }, ev({ attachments: [{ filename: 'r.pdf.txt' }] })).status).toBe('unverified');
    expect(evaluateCriterion(null, ev()).status).toBe('needs-requirement');
  });
});

describe('evaluate', () => {
  const crit = [{ id: 'a', text: 'Docs updated' }, { id: 'b', text: 'Load test passes' }];
  it('needs-requirement counts as unverified, never verified', () => {
    expect(evaluate({ criteria: crit, requirements: {}, evidence: ev() }).verdict).toBe('unverified');
  });
  it('no criteria gives its own state', () => {
    expect(evaluate({ criteria: [], requirements: {}, evidence: ev() }).verdict).toBe('no-criteria');
  });
  it('explanations list problems first and are identical across runs', () => {
    const args = {
      criteria: crit,
      requirements: { a: { type: 'linkedDoc', titleContains: 'docs' }, b: { type: 'checkRecorded', name: 'Load test' } },
      evidence: ev({ remoteLinks: [{ title: 'Search docs', source: 'web', domain: 'kadaru242003.github.io' }], checks: checksOf([{ name: 'Load test', result: 'FAIL', at: '2026-12-01T11:00:00.000Z' }]) }),
    };
    const a = evaluate(args).explanation;
    expect(a).toBe(evaluate(args).explanation);
    expect(a.split('\n')).toEqual([
      'Contradicted: evidence says this is not done.',
      'Load test passes: Latest "Load test" check is FAIL (Dec 1, 11:00 UTC).',
      'Docs updated: Linked doc "Search docs" (web link, kadaru242003.github.io).',
    ]);
  });
  it('formats time without locale', () => {
    expect(when('2026-12-01T09:05:00.000Z')).toBe('Dec 1, 09:05 UTC');
  });
});

// End to end on the seed plan: the evidence each item gets when seeded, plus Accept all on the rules suggestions.
function seededEvidence(item) {
  return ev({
    remoteLinks: item.docs.map((d, i) => ({ id: String(i), title: d.title, source: 'web', domain: 'kadaru242003.github.io' })),
    checks: checksOf(item.checks.map((c) => ({ ...c, by: 'seed' }))),
    issueLinks: [
      ...(item.relates || []).map((h) => ({ type: 'Relates', relation: 'relates to', otherKey: h, otherStatusCategory: HELPERS[h].resolve ? 'done' : 'new', otherResolution: HELPERS[h].resolve ? 'Done' : null })),
      ...(item.blockedBy || []).map((h) => ({ type: 'Blocks', relation: 'is blocked by', direction: 'inward', otherKey: h, otherStatusCategory: HELPERS[h].resolve ? 'done' : 'new' })),
    ],
  });
}

describe('seed plan, end to end', () => {
  it.each(ITEMS.map((i) => [i.ref, i]))('%s gets its planned verdict after Accept all', (_, item) => {
    const criteria = item.criteria.map((text, i) => ({ id: `c${i}`, text }));
    const requirements = suggestAll(criteria);
    expect(evaluate({ criteria, requirements, evidence: seededEvidence(item) }).verdict).toBe(item.expected);
  });

  it('the demo item flips to verified once a real Confluence runbook is linked', () => {
    const item = ITEMS.find((i) => i.ref === 'waitsForConfluence');
    const criteria = item.criteria.map((text, i) => ({ id: `c${i}`, text }));
    const evidence = seededEvidence(item);
    evidence.remoteLinks = [{ id: '9', title: 'Export runbook', source: 'confluence', domain: 'demo.atlassian.net' }];
    expect(evaluate({ criteria, requirements: suggestAll(criteria), evidence }).verdict).toBe('verified');
  });
});

describe('attachment names', () => {
  it('matches wildcards in linear time, so no pattern can hang the gate', () => {
    expect(nameMatches('*.pdf', 'Report.PDF')).toBe(true);
    expect(nameMatches('test-?.log', 'test-1.log')).toBe(true);
    const started = Date.now();
    expect(nameMatches('*a*a*a*a*a*a*a*a*a*a*b', 'a'.repeat(5000))).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
