# Spec 2: verdict engine, Accept all, Forge LLMs suggestions, Verifier

Goal: every work item with acceptance criteria gets a repeatable verdict (verified, unverified or contradicted) with a plain-language explanation, after a human accepts evidence requirements in one click.

Status: approved Nov 28. Dates: Nov 28 to Dec 2.

## 0. Changes folded in from Spec 1 review

0a. Fixed demo project: key PODEMO, name "Proof of Done Demo", on every site.
- If PODEMO exists with our marker, use it. If it exists without our marker, stop with a clear message. No fallback keys or names.
- If the key or the name is reserved (for example by a project in the trash), stop and say exactly which one and how to free it.
- If the marker project has a different name (your site: "Proof of Done Demo 2") and "Proof of Done Demo" is free, rename it automatically.
- Your site: the trashed spike project holds the name. To match judges' sites, it must be permanently deleted from the trash, then the next seed run renames PODEMO. Permanent deletion cannot be undone, so it is your call.

0b. Demo docs on GitHub Pages. Checked on PODEMO-7 (Nov 28): a github.io link shows as a plain web link with no "Connect your Github account" prompt, unlike github.com. Test link removed afterwards.
- docs/demo pages get served from GitHub Pages; seed links point to https://kadaru242003.github.io/proof-of-done/demo/<page>.html
- As far as I know, GitHub Pages on a free personal account needs a public repo. Until the repo is public (before Dec 14), the links work as evidence (the check reads titles, not pages) but clicking them gives a 404. Verify this when switching the repo to public.
- Seed version s2 updates existing doc links in place (same globalId), so your site migrates on the next seed click without new items.

0c. Fix the doubled brackets in link labels ("Web link (github.com)" inside parentheses).

## 1. Verdict engine (pure, deterministic, no LLM)

Per criterion, from its accepted requirement and the evidence snapshot:

| Requirement | Met | Contradicted | Otherwise |
| --- | --- | --- | --- |
| Linked doc (title contains X) | a linked doc title contains X, case-insensitive | never | unverified |
| Check recorded (name N) | latest record named N is PASS | latest record named N is FAIL | unverified |
| No open blocker | no item that blocks this one is open | an item that blocks this one is not in a Done status | n/a |
| Linked item resolved (link type T) | a linked item of type T is in a Done status and its resolution is not Won't Do, Won't Fix, Duplicate, Cannot Reproduce or Declined | never | unverified |
| Field set (field F) | F has a value | never | unverified |
| Attachment (name pattern P) | an attachment name matches P | never | unverified |
| none accepted yet | | | needs a requirement (counts as unverified) |

Work item verdict: any criterion contradicted gives contradicted; every criterion met gives verified; anything else gives unverified. Comments are never evidence.

Explanation: generated from the result by fixed templates, for example "Contradicted: the latest Load test record is FAIL (Dec 1, 11:00), newer than the PASS (Dec 1, 09:00)." The same text appears in the panel and in Verifier answers. No LLM writes or changes it.

## 2. Accept all

- When the panel opens on an item with unaccepted criteria, it shows a suggestion for every criterion at once, labeled "AI suggested" or "Rule suggested".
- One "Accept all" click writes all requirements in one issue property write. The panel updates immediately, then the verdict appears.
- Each line has an optional edit: pick the type and its parameter. Edits are saved the same way.
- Target: suggestions on screen in under 5 seconds; Accept all to verdict in under 2 seconds.

## 3. Forge LLMs suggester (Atlassian-hosted), with the approved limits

- Input sent: only the work item summary and the criterion texts. No comments, no other fields, no user names.
- Output: strict JSON, one requirement per criterion, validated against the six types. Anything invalid for a criterion falls back to the rule suggestion for that criterion.
- Model: the cheapest active Haiku tier from the Forge LLMs model list (claude-haiku-5-5 at the time of writing), temperature 0, output capped at 400 tokens.
- Cache: keyed by a hash of the summary, the criterion texts and the prompt version. A cache hit makes no call and is not counted.
- Caps: 30 calls per site per day (counter in app storage, expires after 2 days); per-site toggle on the setup page; global kill switch LLM_ENABLED (off unless set to true). Any cap or failure falls back silently to the rules suggester.
- Logs: one line per call: site ID, input tokens, output tokens, cached or not, cap state. No work item content.
- Public wording: "Forge LLMs, Atlassian-hosted". The model provider is never named.
- Needs before turning on: a payment method in your Developer Space (your step).

## 3a. Seeded outcomes never depend on model output (approved Nov 28)
- Seeded criteria are worded so each maps to exactly one requirement type. CI fails if a rules suggestion for any seeded criterion differs from the plan.
- The seed stores each seeded item's planned requirements in the PODEMO project property. For seeded items only, every AI suggestion is compared with the plan: a match is shown as "AI suggested"; a mismatch is replaced by the planned requirement, shown as "Rule suggested", and logged as seed_mismatch. Accepted requirements, and so verdicts, are identical on every site.
- A live check script (run on the developer's site, not in CI) runs AI suggestions on all 7 items several times and reports the agreement rate. Below 100%, the criterion gets reworded before the video is recorded.
- Guardrail 1: the pin applies only to items listed in the PODEMO seed property, never to any other issue. A test proves a non-seeded issue always gets the raw AI suggestion.
- Guardrail 2: target 100% AI agreement on seeded items before recording, so the video shows "AI suggested" on every line. The pin is a safety net for judges, not something the demo relies on.
- Testing instructions disclose: "On the seeded demo items, suggestions are checked against the scenario plan so the demo is repeatable."

## 4. Stored verdicts

- App storage key verdict:<issue key> holds: evidence hash, verdict, per-criterion results, explanation, rules version, computed-at.
- Recomputed when the panel opens, on Re-check, and on Jira events for issue updates and issue links. If the evidence hash is unchanged, nothing is recomputed and the explanation stays identical.
- Known limit: Jira sends no event for new web links, so a newly linked doc shows up on the next panel open or Re-check. The gate (Spec 3) rebuilds the hash itself, so it never relies on a stale verdict.

## 5. Record a check

- Panel button "Record check" for any check-type criterion: result PASS or FAIL, optional link. Stored in the proof-of-done-checks issue property with who and when.
- This is how people (and later CI or agents) add check evidence. It is the only way check evidence enters the app.

## 6. Verifier agent

- get-verdict returns the stored verdict, the per-criterion results and the explanation. If no verdict is stored, or the stored hash no longer matches the evidence, it says so instead of answering from stale data.
- The panel's "Ask Verifier" opens Rovo Chat with the Verifier and a pre-filled question about the item.

## 7. Tests (CI)

- Evaluator: every requirement type, met, contradicted and unverified; item verdict combinations; resolution exclusions.
- Explanations: fixed text for each seeded item.
- End to end on the seed plan: accept the rules suggestions for each of the 7 items; the verdict equals the plan's expected outcome.
- LLM layer: malformed JSON, wrong types and extra fields fall back per criterion; cache hit makes no call; per-site cap, toggle and kill switch each stop calls; log lines contain no work item text.
- Seed: fixed key and name behavior (exists with marker, exists without, reserved key, reserved name, rename when free); link migration to github.io.

## 8. Done when

- On PODEMO, Accept all (rules mode) on all 7 items gives exactly the plan's expected verdicts.
- With the LLM on (your site only), all seeded criteria get valid suggestions, verdicts still match the plan, and logs show calls, cache hits and cap state.
- Verifier's answer for PODEMO-5 matches the panel text word for word.
- forge eligibility still reports eligible.

## Out of scope (Spec 3 and later)
The Done gate using stored verdicts, human override, attaching the gate to the PODEMO workflow, agent-aware policy (S1), the reusable verify-completion action (S2).

## Decisions for you
1. Approve this spec, or list changes.
2. Optional, irreversible: permanently delete the trashed spike project so PODEMO can be named "Proof of Done Demo".
3. Add a payment method to the Developer Space before the LLM part is switched on.

## Progress (Nov 28, afternoon)
- Done and tested with mocks (125 tests): verdict engine (step 1), seed update s2 (step 2, verified live), Forge LLMs suggester with all limits and the 3a pin, Accept all, per-line edit, Record PASS/FAIL, stored verdicts, Verifier reading only current verdicts, per-site AI toggle, Reset demo.
- Added: Reset demo on the setup page. Rewrites only the app's own issue properties on the 7 seeded items (no deletes), so verification runs and video takes start at Accept all.
- Deferred to Spec 3: recomputing stored verdicts on Jira events. Verdicts are recomputed on panel open and Re-check; the gate will rebuild the hash itself.
- Waiting on the payment method: live AI calls, and the live agreement check script for 3a guardrail 2.
