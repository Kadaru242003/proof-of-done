import { describe, it, expect } from 'vitest';
import { suggestRequirement } from '../src/core/suggest';

describe('suggestRequirement', () => {
  it.each([
    ['Docs updated', { type: 'linkedDoc', titleContains: 'docs' }],
    ['Documentation published', { type: 'linkedDoc', titleContains: 'docs' }],
    ['Runbook updated', { type: 'linkedDoc', titleContains: 'runbook' }],
    ['Design spec linked', { type: 'linkedDoc', titleContains: 'design spec' }],
    ['Load test passes', { type: 'checkRecorded', name: 'Load test' }],
    ['Unit tests pass', { type: 'checkRecorded', name: 'Unit tests' }],
    ['Security review signed off', { type: 'checkRecorded', name: 'Security review' }],
    ['Accessibility check passes', { type: 'checkRecorded', name: 'Accessibility check' }],
    ['QA sign-off', { type: 'checkRecorded', name: 'QA sign-off' }],
    ['No open blocker bugs', { type: 'noOpenBlocker' }],
    ['QA task done', { type: 'linkedIssueResolved', linkType: 'Relates' }],
  ])('"%s"', (text, expected) => {
    expect(suggestRequirement(text)).toMatchObject(expected);
  });

  it('marks every rules suggestion with its source', () => {
    expect(suggestRequirement('Docs updated').source).toBe('rules');
  });

  it('returns null when no rule fits, instead of guessing', () => {
    expect(suggestRequirement('Feels fast')).toBeNull();
    expect(suggestRequirement('')).toBeNull();
  });
});
