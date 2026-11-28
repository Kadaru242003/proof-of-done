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
   - check records from app storage (name, result, at, by)
   - the time the item first entered the In Progress status category, from the changelog
4. Snapshot and hash. Canonical JSON with sorted keys. Includes rules version, criteria, accepted requirements, and evidence items. Excludes status and any computed-at time.
5. Requirement types stored per criterion (data model only in this spec; the evaluator is Spec 2): linkedDoc(titleContains), linkedIssueResolved(linkType), checkRecorded(name), fieldSet(fieldId), attachment(namePattern), noOpenBlocker.
6. Seed scenario, idempotent:
   - Creates the company-managed POD project if it does not exist (falls back to PODX if POD is taken by something else), marks it with a project property, and never creates twice.
   - Creates 7 work items, each with acceptance criteria and NO accepted requirements (so the demo shows Accept all):
     a. all evidence present (will verify)
     b. docs link missing (unverified). This is the demo item: it waits for a real Confluence page, linked live with Jira's "Link Confluence page" action, then Re-check flips it to verified
     c. load test PASS then a newer FAIL (contradicted)
     d. agent-style "done, ready to close" comment and no evidence (unverified)
     e. linked Bug that blocks it is still open (contradicted)
     f. evidence missing, to be overridden in the demo
     g. mixed: two verified, one unverified
   - Check records are written to app storage by the seed.
   - Button disabled while running; a second click reports "already seeded".
7. Rule-based suggester for the seeded criteria wording, so the demo works with the LLM switched off. (The LLM suggester is Spec 2.)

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
