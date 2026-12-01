# Spec 3: Done gate, human override, safe one-click attach

Status: draft for approval (Nov 28). Proposed dates: Nov 29 to Dec 2 (plan had Dec 7 to 9; we are ahead).

## Facts this spec rests on (checked Nov 28)
- Uninstall blocks transitions: Atlassian lists "the app providing the workflow validator is uninstalled" among the cases where a Forge validator evaluates to false, and a failed validator stops the transition. It is not skipped.
- Adding a Forge validator through the REST API (POST /rest/api/3/workflows/update) is reported as unreliable (Atlassian ticket ECO-911 and a forum thread with "invalid payload" errors). Adding it in the workflow editor works (spike C2).
- PODEMO is created from the company-managed kanban template, which gives it its own "Software Simplified Workflow Scheme" and workflow (spike C3). Sharing only happens if someone changes it by hand.

## 1. The gate
- Runs on the transition into Done, on PODEMO only.
- At transition time it rebuilds the evidence and, if the stored verdict is out of date, recomputes it with the rules engine (deterministic, no AI). This replaces "click Re-check first": the result is the same verdict the panel would show, and judges never hit a stale-verdict block.
- Allows Done when the verdict is verified, or when a valid human override exists. Blocks otherwise, with the explanation's first line and "A human can override with a written reason in the Proof of Done panel."
- Latency target: under 2 seconds (spike measured 408 to 660 ms for a simpler check). Logged per run.
- If the gate itself errors (Jira down, timeout), it blocks with "Proof of Done could not check this item. Try again, or remove the gate on the setup page." It never silently allows.

## 2. Human override
- In the panel, when the verdict is not verified: a reason box (at least 10 characters) and an Override button.
- Stored in the issue property proof-of-done-override: who, when, reason, and the evidence hash at that moment. Also posted as a Jira comment for the audit trail.
- An override is valid only for the evidence it was given for. If evidence changes afterwards, the override no longer applies and the panel says so.
- The Verifier reports overrides as overrides ("Overridden by <name>: <reason>"), never as verified.

## 3. Safeguard 1: scope, PODEMO only
- Before touching anything, setup checks: PODEMO's workflow scheme is used by PODEMO alone, and the workflow behind its Done transition is used by that scheme alone.
- Recommendation (needs your OK, see Decisions): if either is shared, setup changes nothing and shows exactly what is shared and the manual steps, instead of copying schemes. Reason: the template already gives PODEMO its own scheme, so sharing only appears after manual edits, and copying schemes through the API adds the riskiest code to the least likely case.
- Proof:
  - Tests with the fake Jira: shared scheme, shared workflow, and normal case; in the shared cases no write call is made.
  - Live safety check on every setup run: snapshot the validators on every workflow except PODEMO's before and after, compare hashes, and show "Other projects unchanged: N workflows checked" on the setup page. Any difference is shown as an error and logged.

## 4. Safeguard 2: idempotent
- Setup reads the Done transition's rules first. If our validator is already there, it does nothing and says "Gate already attached".
- Lock in app storage (same pattern as the seed). The button is disabled while it runs.
- Test: two runs in a row produce exactly one validator and no new workflow or scheme.

## 5. Safeguard 3: uninstall
- Blast radius: only PODEMO's Done transition (safeguard 1). No other project can be blocked.
- Setup page gets a "Remove gate" button that takes our validator off PODEMO's Done transition. Idempotent, same lock.
- Testing instructions, in this order: "Before uninstalling, click Remove gate. If you already uninstalled: Jira settings, Work items, Workflows, open the PODEMO workflow, select the Done transition, Validate details, delete Proof of Done gate, Update workflow. Other projects are not affected."
- If Forge sends an uninstall event to the app, we also try to remove the gate there, but the documented steps never depend on it.

## 6. Attaching the gate: spike first
- Half-day spike: can the app add its validator to PODEMO's Done transition through POST /rest/api/3/workflows/update (rule key from GET /rest/api/3/workflows/capabilities)?
- Pass: Attach and Remove gate are one click on the setup page.
- Fail: setup shows the 5-step manual attach (spike C2 showed it takes about a minute) with a "Check" button that confirms the gate is attached. Testing instructions carry the same steps (rules requirement 7).
- Either way, safeguards 1 and 2 apply to whatever setup does.

## 7. Verdict freshness on events (deferred from Spec 2)
- Triggers on issue updated and issue link created or deleted recompute the stored verdict for items that have accepted requirements. Rules only, no AI calls.
- Web links still have no Jira event; the gate covers that case by rebuilding evidence itself.

## 8. Tests
- Gate: verified allows; unverified and contradicted block with the right text; stale verdict is recomputed, not trusted; override allows only for its own evidence hash; gate error blocks.
- Override: reason length, property and comment written, invalidated by evidence change.
- Scope, idempotency and remove: as in sections 3 to 5, against the fake Jira.

## 9. Done when
- On PODEMO after Reset demo: PODEMO-3 moves to Done; PODEMO-5 and PODEMO-7 are blocked with their reasons; PODEMO-8 moves to Done after an override with a reason, and the comment is on the item; adding evidence after an override blocks again.
- Setup run twice: one validator, one workflow, "Other projects unchanged" shown.
- Remove gate, then all PODEMO items move freely.
- Dec 9 cut-line checkpoint met early: M1 to M7 complete on a clean install, following only the testing instructions.

## Decisions for you
1. Approve this spec.
2. Shared scheme case: stop and explain (recommended), or build the copy-scheme path.
3. Clean install for the checkpoint: your demo site can't give a truly fresh install (PODEMO's key and name stay reserved by the trash). Recommendation: a second Atlassian account (for example your GW email) to provision a second demo site, used only for clean-install tests. Free, about 10 minutes, and it matches what judges get.

## Progress

- Nov 28: spike, as the user in the browser. The validator payload for PODEMO's Done transition (id 41) passed POST /rest/api/3/workflows/update/validation with no errors. Scheme 10203 is used only by PODEMO; its workflow is used only by that scheme.
- Nov 28: src/core/gateSetup.js written test-first (15 tests): scope checks (shared scheme, shared workflow, per-type workflows all stop and explain), idempotent attach, remove that touches only our validator, before/after fingerprint of every other workflow. Extension key built at runtime from getAppContext(), so dev and production each get the right key.
- Nov 28: setup page has a Done gate section with Attach gate and Remove gate, a lock, and the "Other projects unchanged: N workflows checked" line. Workflow calls go as the app first and retry as the admin if Jira refuses the app (logged as gate_asapp_refused).
- Next: live test on PODEMO. The gate function itself is still the stub that allows everything, so attaching it changes nothing for users yet.
- Nov 28, live on dev (v3.7.0): Attach gate and Remove gate both worked as the app (no asUser fallback, so ECO-911 did not hit us). Both runs reported "another workflow changed". Cause, checked with two read-only snapshots and no change in between: built-in workflows "Builds Workflow" and "jira" return new random rule ids on every read. With rule ids left out, all 103 workflows match. Fixed the fingerprint to ignore rule ids and added a test.
- Nov 28: real gate and override built (11 new tests). Gate: rebuilds evidence, recomputes a stale verdict with rules, allows verified or a valid override, blocks with the verdict line, the first problem and the override hint; any error blocks. Override: reason 10 to 500 characters, property proof-of-done-override {by, byName, at, reason, hash, verdictAtTime}, audit comment with a mention, refused on verified items, stops applying when the hash changes. Not part of the evidence hash. Reset demo clears overrides. Verifier adds "Overridden by <name> on <date>: <reason>" after the verdict, never reports it as verified. Not built yet: event-driven recompute (section 7).
- Nov 28, live on dev (v3.9.0), after Reset demo and Attach gate, all done-when gate checks passed: PODEMO-3 to Done (verified, 780 ms); PODEMO-5 blocked (contradicted, FAIL newer than PASS, 707 ms); PODEMO-7 blocked (open blocker PODEMO-2, 431 ms); PODEMO-8 blocked (unverified, 231 ms), then Done after an override (259 ms); after new check records PODEMO-8 blocked again with "override no longer applies" (334 ms). Earlier the same day: attach twice gave one validator, Remove gate freed the transition, other 102 workflows unchanged.
- Nov 28: approved addition. Reset demo restores the full seeded starting state of the 7 seeded items only: status back to Backlog, seeded summary and description, check records, no requirements, no override, web links not created by the seed removed (including a Confluence runbook link added on camera), seeded links put back, extra issue links removed when both ends are in PODEMO. It never deletes attachments or changes helpers or other projects; those are reported item by item and the page shows "Reset is not complete" with the list. 6 new tests.
- Nov 28: startedAt (derived from status moves, used by no rule) removed from the evidence hash, so moving an item never invalidates its verdict or override.
- Nov 28: section 7 built. Trigger on issue updated and issue link created or deleted (ignoreSelf) rechecks the item and items linked to it one hop out, only those with accepted requirements, rules only. 6 new tests. Panel hides the stale-override note once an item is verified.
- Nov 28, live on dev: issue link events arrive flat (sourceIssueId and destinationIssueId at the top level, not under issueLink). Fixed. Removing PODEMO-7's blocker link recomputed PODEMO-7 to verified in the background (1001 ms, 2 items checked). Reset demo put the Blocks link back. Open: the gate also covers the 2 helper items (PODEMO-1, PODEMO-2), which have no criteria, so a helper cannot be moved to Done. Recommended fix awaiting approval: the gate always allows the seeded helpers.
- Nov 28, approved: general rule instead of exempting helpers by key. The gate checks only items with an acceptance criteria section; items without one pass and the panel shows "No acceptance criteria to verify". Guard: if the section is gone but requirements were accepted, the gate blocks with "Acceptance criteria were removed after evidence was set up. Restore them, or override with a reason." 4 new tests. Rule written into docs/testing-instructions.md (first draft, install link added Dec 1).
- Nov 28, live on dev: PODEMO-2 (no criteria) passed the gate (932 ms); PODEMO-7 showed Verified while its blocker was resolved; Reset reported PODEMO-2 out of place, then reported success once it was moved back. Spec 3 complete except the Dec 1 clean-install checkpoint (M1 to M7 on the second account's site, installed via the production installation link).
- Nov 28, approved (option B plus audit comments for checks): the app stores no account IDs or names. Recording a check or an override posts an audit comment that mentions the person; the property stores only the comment ID; the panel and Verifier read the name live from the comment. A check record or override counts only while its audit comment exists (deleted comment: uncounted, with a panel note; override invalid with its own gate message). Seeded records use source "seed". Comment deletion triggers a recompute. Old records holding account IDs no longer count. Wording about what goes to Forge LLMs is now identical on the setup page, in the testing instructions and in docs/privacy.md. 6 new tests (183 total).
- Nov 28, clean-install run on one-atlas-jsgh (second account, production install link): install, seed (20 s), attach gate (101 other workflows unchanged), PODEMO-5 blocked, PODEMO-8 override with the name read live from the audit comment, all passed. Found: Confluence links added through Jira's native "Confluence content" flow give the app the placeholder title "Wiki Page" (Jira resolves the title per caller; the app account cannot see the page). Approved fix: the panel reads links as the viewer and saves titles in issue property proof-of-done-link-titles {linkId: {title, confirmedAt}}; labelled "title confirmed by a viewer with access"; unconfirmed Confluence links match nothing and the reason says so. RULES_VERSION r2. Also fixed: setup page shows "Create the demo data first" instead of a raw 404 and refreshes the gate status after seeding; item list sorted by key with titles; panel dates in the viewer's time zone (Verifier says UTC). 189 tests.
- Nov 28: viewer-confirmed titles did not work: a diagnostic showed the panel's request on behalf of the viewer (bridge requestJira) also gets the "Wiki Page" placeholder. Approved option 2, no Confluence scope: same-site Confluence addresses added with "Add web link" are labelled "Confluence page on this site (linked as a web link, title as entered)"; Jira's own Confluence links with a placeholder title count for nothing and the reason says to use Add web link. Viewer-confirm code, its storage (proof-of-done-link-titles) and the diagnostic were removed. RULES_VERSION r3. 187 tests.
- Nov 30: same-site check fixed. Link 'self' addresses point at Atlassian's API gateway when the app reads Jira, so the site host now comes from /rest/api/3/serverInfo (only when a link points at a /wiki/ address; if it cannot be read, links stay plain web links). Tests now use gateway 'self' addresses.
- Dec 1: clean-install run continued on one-atlas-jsgh (production 2.7.0): PODEMO-4 Verified through a same-site Confluence web link with the honest label; PODEMO-9 check record with live name from the audit comment; PODEMO-2 (no criteria) moved to Done freely; PODEMO-7 Verified once its blocker was Done. Fixed: seeded check records dated Nov 1, 2026 (seed s5), so checks recorded in a demo are always newer; Reset says "removed a Confluence page link" instead of the placeholder title. 189 tests.
- Dec 1, approved: gate on any eligible project. Read-only check on the dev site first: 26 projects, 5 eligible (PODEMO, MP, MSD, PLAT, MC), 2 shared, 14 per-type workflows, 5 team-managed. The setup page lists only eligible projects (demo first) with Attach and Remove per project, and one line counting the rest by reason. Every safeguard is unchanged and applies per project; gate status is read live from each workflow, nothing stored. Uninstall steps cover every attached project. 5 new tests (204).
