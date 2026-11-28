import { describe, it, expect } from 'vitest';
import { describeRequirement, describeLinkSource } from '../src/core/describe';

describe('labels', () => {
  it('names the linked doc type honestly', () => {
    expect(describeRequirement({ type: 'linkedDoc', titleContains: 'runbook' })).toBe('Linked doc whose title contains "runbook"');
    expect(describeRequirement(null)).toBe('Needs a requirement');
  });
  it('calls a link a Confluence page only when Jira says it is one', () => {
    expect(describeLinkSource({ source: 'confluence', domain: 'x.atlassian.net' })).toBe('Confluence page');
    expect(describeLinkSource({ source: 'web', domain: 'github.com' })).toBe('Web link (github.com)');
  });
});
