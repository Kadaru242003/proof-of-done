import { describe, it, expect } from 'vitest';
import { applyPin } from '../src/core/pin';

const ai = {
  a: { type: 'checkRecorded', name: 'Load test', source: 'ai' },
  b: { type: 'linkedDoc', titleContains: 'documentation', source: 'ai' },
};
const plan = {
  a: { type: 'checkRecorded', name: 'Load test', source: 'rules' },
  b: { type: 'linkedDoc', titleContains: 'docs', source: 'rules' },
};

describe('applyPin', () => {
  it('guardrail 1: a non-seeded issue always gets the raw AI suggestion', () => {
    const r = applyPin(ai, null);
    expect(r.suggestions).toBe(ai);
    expect(r.mismatches).toEqual([]);
  });

  it('keeps an AI suggestion that matches the plan, labeled AI', () => {
    expect(applyPin(ai, plan).suggestions.a).toEqual({ type: 'checkRecorded', name: 'Load test', source: 'ai' });
  });

  it('replaces a mismatch with the planned requirement, labeled as a rule, and reports it', () => {
    const r = applyPin(ai, plan);
    expect(r.suggestions.b).toEqual({ type: 'linkedDoc', titleContains: 'docs', source: 'rules' });
    expect(r.mismatches).toEqual(['b']);
  });

  it('never labels a rule suggestion as AI, even when it matches the plan (rules mode, AI off)', () => {
    const rulesOnly = { a: { type: 'checkRecorded', name: 'Load test', source: 'rules' } };
    expect(applyPin(rulesOnly, plan).suggestions.a.source).toBe('rules');
  });

  it('leaves criteria the plan does not cover untouched', () => {
    const extra = { ...ai, c: { type: 'noOpenBlocker', source: 'ai' } };
    expect(applyPin(extra, plan).suggestions.c).toEqual({ type: 'noOpenBlocker', source: 'ai' });
  });
});
