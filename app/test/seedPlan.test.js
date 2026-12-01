import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { ITEMS, HELPERS } from '../src/core/seedPlan';
import { suggestRequirement } from '../src/core/suggest';

const latestByName = (checks) => {
  const m = {};
  for (const c of [...checks].sort((a, b) => a.at.localeCompare(b.at))) m[c.name] = c.result;
  return m;
};

// Same rules the write-up will describe, applied to the plan's own data.
function outcomeOf(item) {
  const latest = latestByName(item.checks);
  const reqs = item.criteria.map(suggestRequirement);
  const hasFailAfterPass = Object.values(latest).includes('FAIL');
  const hasOpenBlocker = (item.blockedBy || []).some((h) => !HELPERS[h].resolve);
  if (hasFailAfterPass || hasOpenBlocker) return 'contradicted';
  const met = reqs.every((r) => {
    if (r.type === 'linkedDoc') return item.docs.some((d) => d.title.toLowerCase().includes(r.titleContains));
    if (r.type === 'checkRecorded') return latest[r.name] === 'PASS';
    if (r.type === 'noOpenBlocker') return !hasOpenBlocker;
    if (r.type === 'linkedIssueResolved') return (item.relates || []).every((h) => HELPERS[h].resolve) && (item.relates || []).length > 0;
    return false;
  });
  return met ? 'verified' : 'unverified';
}

describe('seed plan', () => {
  it('has the 7 items with unique refs', () => {
    expect(new Set(ITEMS.map((i) => i.ref)).size).toBe(7);
  });

  it('gives every seeded criterion a rules suggestion (demo works with the LLM off)', () => {
    for (const i of ITEMS) for (const c of i.criteria) expect(suggestRequirement(c), `${i.ref}: ${c}`).not.toBeNull();
  });

  it.each(ITEMS.map((i) => [i.ref, i]))('%s reaches its expected outcome under the rules', (_, item) => {
    expect(outcomeOf(item)).toBe(item.expected);
  });

  it('never relies on a comment for any outcome', () => {
    const claim = ITEMS.find((i) => i.claimComment);
    expect(claim.expected).toBe('unverified');
  });

  it('contradicted only comes from a FAIL record or an open blocker', () => {
    for (const i of ITEMS.filter((x) => x.expected === 'contradicted')) {
      const fail = Object.values(latestByName(i.checks)).includes('FAIL');
      const blocker = (i.blockedBy || []).length > 0;
      expect(fail || blocker, i.ref).toBe(true);
    }
  });

  it('every linked doc has a page in docs/demo', () => {
    for (const i of ITEMS) for (const d of i.docs) {
      expect(existsSync(new URL(`../../docs/demo/${d.file}`, import.meta.url)), d.file).toBe(true);
    }
  });
});

describe('seeded check dates', () => {
  it('are all in the past (Nov 1, 2026), so checks recorded in a demo are always newer', async () => {
    const { ITEMS } = await import('../src/core/seedPlan');
    const dates = ITEMS.flatMap((i) => i.checks.map((c) => c.at));
    expect(dates.length).toBeGreaterThan(0);
    for (const d of dates) expect(d.startsWith('2026-11-01T')).toBe(true);
  });
});
