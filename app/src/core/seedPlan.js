// The demo scenario. Pure data, so tests can check that every outcome follows the verdict rules:
//   verified     every criterion's requirement is met
//   contradicted a criterion has a FAIL check record newer than its latest PASS, or an open blocker
//   unverified   anything else: missing or not-yet-recorded evidence
// Comments are never evidence. Item "agentClaim" has a "done" comment and stays unverified.

// Served by GitHub Pages from docs/. github.io links render as plain web links in Jira (checked Nov 28).
export const DOCS_BASE = 'https://kadaru242003.github.io/proof-of-done/demo/';
export const docUrl = (file) => DOCS_BASE + file.replace(/\.md$/, '.html');
export const SEED_VERSION = 's5'; // s5: seeded check records dated Nov 1, 2026, always in the past
export const PROJECT_KEY = 'PODEMO';
export const PROJECT_NAME = 'Proof of Done Demo';

// Fixed timestamps keep check-record order identical on every site. They are in the past, so a check
// someone records during a demo is always newer than the seeded ones.
const T = (h, m = 0) => `2026-11-01T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;

export const HELPERS = {
  qaTask: { summary: 'QA: regression pass for saved cards', type: 'Task', resolve: true },
  invoiceBlocker: { summary: 'Invoice PDF renders blank on Safari', type: 'Bug', resolve: false },
};

export const ITEMS = [
  {
    ref: 'verified',
    summary: 'Checkout: save cards for later',
    criteria: ['Docs updated', 'Load test passes', 'QA task done', 'No open blocker bugs'],
    docs: [{ title: 'Saved cards docs', file: 'saved-cards-docs.md' }],
    checks: [{ name: 'Load test', result: 'PASS', at: T(9) }],
    relates: ['qaTask'],
    expected: 'verified',
    why: 'Every requirement is met: linked docs, a PASS load test, the QA task is resolved, no open blockers.',
  },
  {
    ref: 'waitsForConfluence',
    summary: 'Export: download report as CSV',
    criteria: ['Runbook updated', 'Unit tests pass'],
    docs: [],
    checks: [{ name: 'Unit tests', result: 'PASS', at: T(9) }],
    expected: 'unverified',
    why: 'No linked runbook yet. The demo links a real Confluence page titled with "runbook" and Re-check flips it to verified.',
  },
  {
    ref: 'failAfterPass',
    summary: 'Search: results under 200 ms',
    criteria: ['Load test passes', 'Docs updated'],
    docs: [{ title: 'Search performance docs', file: 'search-docs.md' }],
    checks: [
      { name: 'Load test', result: 'PASS', at: T(9) },
      { name: 'Load test', result: 'FAIL', at: T(11) },
    ],
    expected: 'contradicted',
    why: 'The latest load test record is FAIL, newer than the PASS.',
  },
  {
    ref: 'agentClaim',
    summary: 'Notifications: weekly email digest',
    criteria: ['Unit tests pass', 'Docs updated'],
    docs: [],
    checks: [],
    claimComment: 'Coding agent update: implemented and tested, ready to close.',
    expected: 'unverified',
    why: 'An agent comment claims done, but comments are not evidence: no test record and no linked docs.',
  },
  {
    ref: 'openBlocker',
    summary: 'Billing: invoice as PDF',
    criteria: ['Docs updated', 'No open blocker bugs'],
    docs: [{ title: 'Invoice PDF docs', file: 'invoice-docs.md' }],
    checks: [],
    blockedBy: ['invoiceBlocker'],
    expected: 'contradicted',
    why: 'A linked Bug that blocks this item is still open.',
  },
  {
    ref: 'override',
    summary: 'Login: rate limit failed attempts',
    criteria: ['Security review signed off', 'Docs updated'],
    docs: [{ title: 'Login rate limit docs', file: 'rate-limit-docs.md' }],
    checks: [],
    expected: 'unverified',
    why: 'No security review record. The demo shows a human override with a written reason.',
  },
  {
    ref: 'mixed',
    summary: 'Profile: avatar upload',
    criteria: ['Design spec linked', 'QA signed off', 'Accessibility check passes'],
    docs: [{ title: 'Avatar upload design spec', file: 'avatar-design-spec.md' }],
    checks: [{ name: 'QA', result: 'PASS', at: T(10) }],
    expected: 'unverified',
    why: 'Two criteria are met; the accessibility check has no record yet.',
  },
];
