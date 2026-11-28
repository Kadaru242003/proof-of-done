# Spec 1: evidence collector and seed data

Goal: for any Jira work item, produce a deterministic evidence snapshot and hash, and give judges a one-click demo scenario that exercises every verdict outcome.

Dates: Mon Nov 30 to Wed Dec 2. Checkpoint 2.

## In scope
1. New app folder app/ (the spike folder stays separate and is thrown away). Manifest: Jira required, no Confluence scopes. Runs on Atlassian from day one.
2. Criteria parser. Reads the description section that starts with "Acceptance criteria" and takes each numbered or bulleted line as one criterion. Criterion ID = SHA-256 of its normalized text, so IDs survive reordering.
3. Evidence collector (Jira only). Per work item:
   - remote links (id, title, url, application type)
   - issue links (id, type, direction, other key, other status category, other resolution, other issue type)
   - fields named by requirements (value present or not)
   - attachments (id, filename)
   - check records from the Jira issue property proof-of-done-checks (name, result, at, by)
   - the time the item first entered the In Progress status category, from the changelog
4. Snapshot and hash. Canonical JSON with sorted keys. Includes rules version, criteria, accepted requirements, and evidence items. Excludes status and any computed-at time.
5. Requirement types stored per criterion (data model only in this spec; the evaluator is Spec 2): linkedDoc(titleContains), linkedIssueResolved(linkType), checkRecorded(name), fieldSet(fieldId), attachment(namePattern), noOpenBlocker.
6. Seed scenario, idempotent (source of truth: app/src/core/seedPlan.js, checked by app/test/seedPlan.test.js).
   Verdict rules the outcomes follow, and the write-up will describe:
   - verified: every criterion's requirement is met
   - contradicted: a FAIL check record is newer than the latest PASS, or an open item blocks this one. Nothing else can contradict.
   - unverified: everything else (missing or not yet recorded evidence)
   - comments are never evidence

   | Item | Criteria | Evidence seeded | Expected |
   | --- | --- | --- | --- |
   | Checkout: save cards for later | Docs updated; Load test passes; QA task done; No open blocker bugs | web link "Saved cards docs", Load test PASS, QA task linked and resolved | verified |
   | Export: download report as CSV | Runbook updated; Unit tests pass | Unit tests PASS only | unverified (demo: link a real Confluence runbook page, Re-check, flips to verified) |
   | Search: results under 200 ms | Load test passes; Docs updated | web link, Load test PASS then a newer FAIL | contradicted (FAIL record) |
   | Notifications: weekly email digest | Unit tests pass; Docs updated | only a comment claiming done | unverified (comments are not evidence) |
   | Billing: invoice as PDF | Docs updated; No open blocker bugs | web link, an open Bug blocks it | contradicted (open blocker) |
   | Login: rate limit failed attempts | Security review signed off; Docs updated | web link only | unverified (demo: human override with a reason) |
   | Profile: avatar upload | Design spec linked; QA sign-off; Accessibility check passes | web link, QA sign-off PASS | unverified (one check missing) |

   Mechanics:
   - Project POD, or PODEMO if POD exists without our marker. A project property records progress, so a second click reports "already seeded" and a failed run resumes without duplicates.
   - Runs in a background queue (up to 15 minutes), because about 40 Jira calls can exceed a UI call's time limit. The setup page locks its button and polls for progress.
   - No accepted requirements are written, so the demo starts at Accept all.
7. Rule-based suggester for the seeded criteria wording, so the demo works with the LLM switched off. (The LLM suggester is Spec 2.)

## Design calls made during the build (Nov 28)
- Requirements and check records are stored as Jira issue properties (proof-of-done-requirements, proof-of-done-checks), not app storage. Reason: they survive app reinstalls, which keeps verdicts repeatable across the judges' install and reinstall. App storage keeps only locks, seed status and (later) the verdict cache and LLM counters.
- Remaining limit: an admin with API access can edit issue properties directly. Acceptable for this product; noted for the write-up's limitations section.

## Linked doc rules (approved Nov 28)
- Requirement type name in code, UI and write-up: "Linked doc" (a Confluence page or web link whose title matches).
- Each linked doc shows its real source. "Confluence page" only when Jira stores the link with the Confluence application type. Everything else shows as "Web link" with its domain.
- Seeded links point to public pages in this repo (docs/demo/) and always show as "Web link". They are never labeled or described as Confluence pages, in the UI or in any public material.
- The repo goes public before the Dec 14 to 15 clean-install test, after a check that no secrets or tokens are in its history.

## Out of scope
Verdict evaluator, panel UI, Accept all, gate, override, Verifier agent, LLM calls. Those are Specs 2 and 3.

## Tests (run in CI on every push)
- Parser: numbered list, bullets, no section, extra blank lines, reordering keeps IDs.
- Canonical hash: key order and array order of evidence do not change the hash; any evidence change does.
- Repeatability: build the snapshot twice from the same fixture, identical hash.
- Collector: fixtures from real API responses captured on the demo site.
- forge lint and forge eligibility run in CI only if you add FORGE_EMAIL and FORGE_API_TOKEN as GitHub repository secrets. Your decision; without them CI runs the unit tests only.

## Done when
- One click on the setup page creates POD and the 7 items in under 30 seconds; a second click changes nothing.
- For each seeded item, the collector output matches a checked-in expected snapshot.
- Hashes are identical across two runs and across uninstall and reinstall.
- forge eligibility reports eligible.
