# Plan facts and pre-submission checklist

Source: official Codegeist 2026 rules and Atlassian answers on the developer forum, confirmed Nov 28.

## Facts that shape the plan
1. Video must be under 5 minutes. Target about 3.
2. Judging runs Jan 5 to Feb 3, 2027; winners around Feb 15. The app, the installation link and LLM funding must keep working through Feb 15.
3. A submission can win at most one category prize plus one bonus prize. Atlassian can reassign the category.
4. Tech Implementation is judged as a genuine, non-trivial implementation, not a shallow wrapper or a single hardcoded demo. The panel must work on the site's own demo issues, not just PODEMO, and the video shows that.
5. Ties break on Tech Implementation first.
6. Judges install the production version on demo sites with Rovo and Forge LLMs available.
7. Setup instructions must cover every configuration step, including attaching the gate to a workflow.

## Pre-submission checklist (order agreed Dec 2: everything technical is final before the video)

Rule: after the video is recorded, only fixes that change nothing visible on screen. Anything visible means re-recording the affected shots.

### 1. Final technical pass (Dec 3 to 6)
- [ ] All tests pass; forge lint clean; forge eligibility says eligible for Runs on Atlassian.
- [ ] History scanned for secrets (gitleaks or trufflehog on the full history); npm audit reviewed.
- [ ] Go-ahead from Harshith, then repo made public.
- [ ] GitHub Pages serving docs/ (demo pages and privacy.html load).
- [ ] Distribution details updated: privacy policy URL from the gist to the GitHub Pages page; support contact to the repo's Issues page.
- [x] Spike app (proof-of-done-spike) uninstalled from the dev site (Dec 2, via Administration, Connected apps; forge uninstall failed on the Confluence link). Not listed under My apps in the console. Note: the Developer Space is also named proof-of-done-spike and holds the real app; never delete the Developer Space.
- [x] Payment method: PayPal (no card expiry), linked to the Forge App Hosting subscription for proof-of-done, Standard, next bill estimate USD 0.00 on Jan 1, 2027 (checked Dec 2). Keep the PayPal account active through Feb 2027.
- [x] Production LLM kill switch ON before the clean-install test, so the test and the tagged version cover AI suggestions: forge variables set --environment production LLM_ENABLED true. Keep it on through Feb 15.
- [ ] manifest.yml has app.rovo (tag, description up to 100 characters, keywords up to 50 characters combined), required for apps with rovo:mcp or rovo:skill modules. Enforced for deployments from Jan 5, 2027, the first day of judging, so any fix deployed during judging is blocked without it. (Present since Dec 1: tag pod, 3 keywords.)
- [x] Full clean-install test on jsgh (second account, fresh state), Dec 2:
  - [x] Installation link from production installs cleanly; seed gives PODEMO "Proof of Done Demo" and the 7 planned verdicts. (Dec 2, jsgh, after uninstall and permanent delete of PODEMO: seed 15 s; all 7 verdicts as planned. Found: the gate list did not show PODEMO right after seeding until a reload, because Jira's project search lags; fixed in setup.jsx with a re-check every 3 s, up to 6 times, shipped as submission-2. Fix checked by tests and build, not by a second fresh seed.)
  - [x] AI suggested on every seeded line with production LLM on (PODEMO-3 seen directly; others confirmed by the month counter: 7 AI calls before the MSD items, one per demo item).
  - [x] Per-site cap active in production: logs show capUsed 1 and 2 of 30, monthUsed 8 and 9 of 200, valid 2 of 2, and cached repeats.
  - [x] Gate attach, block, override, Reset, Remove and re-attach all pass, on PODEMO and on MSD (real project): PODEMO-3 moved, PODEMO-5 and -8 blocked with reasons, PODEMO-8 moved after override; MSD-19 blocked, MSD-21 (no criteria) moved; every change reported 101 or 102 other workflows unchanged.
  - [x] Verifier: "Can PODEMO-6 move to Done?" answered word for word (blocked, agent claim, both criteria, accept first); PODEMO-999 answered "You do not have access to PODEMO-999, or it does not exist."
  - [x] Verify completion added to a custom agent in Rovo Studio and answers (dev Dec 1, production jsgh Dec 2).
  - [x] Panel checked on 3 work items outside PODEMO (MSD-19, MSD-20 with AI suggested evidence; MSD-21 No criteria).
- [x] Tag submission-1 (commit 4dcc9c7, pushed) and production deployed from it: version 2.17.0, LLM on, lint clean (Dec 2).
- [x] Tag submission-2 (commit 69a74bf, setup page re-check fix) and production deployed from it: version 2.18.0, 204 tests, lint clean (Dec 4). The video is recorded from this tag unless the audit adds a fix.

### 2. Independent audit (around Dec 5)
- [x] One read-only independent review pass on a separate branch: security, edge cases on a fresh site, testing instructions followed literally (Dec 4, 27 findings).
- [x] Fixed (Dec 4, 211 tests): panel changes check Jira permissions (edit for Accept all and checks, move for overrides); audit comments count only if the app posted them and they match the record (checks: name and result; overrides: evidence fingerprint in the comment); seeded check records count only on PODEMO; Accept all and suggestions refuse always-true evidence (fields every item has, title matches under 3 characters, wildcard-only patterns); attachment patterns are simple wildcards matched in bounded time (no regular expressions); blockers found by link direction (rules r4); setup-page resolvers for seed status and settings are setup-page only; Reset takes the seed lock; demo project creation without permission gives a clear blocked message; Reset finds Backlog by name or by "to do" category; the gate list always checks PODEMO and says when the project list is cut off; AI output room scales with the number of criteria; the setup page shows load errors; the panel says when the description mentions acceptance criteria but no list was found, and shows Accept all only when there are suggestions. Docs: testing instructions rewritten (prerequisites, 10-character override, Re-check instead of "updates by itself", numbered panel section, runbook shortcut in the 3-minute path, Verifier and Studio paths, 7b needs a company-managed project, known limits); privacy policy lists what Rovo receives and the demo project lead; write-up limitations.
- [x] submission-3 (commit fc01bdc) deployed: production 2.19.0, dev 3.26.0, 211 tests, lint clean. Live check on dev, Dec 4: setup page loads; PODEMO-5 Accept all gives Contradicted with AI suggested evidence; Record PASS posts the audit comment and turns it Verified ("Load test PASS, recorded by harshith kadaru"), so the permission check and the matching-comment rule work on real Jira. The override path is checked in the recording rehearsal.
- [x] Not fixed, agreed Dec 4: requirements stay in Jira issue properties (an editor could also set them through the REST API, the same power the panel already gives them); no stored "had criteria" marker; seed resume after a crash mid-item can duplicate an item (low likelihood; two clean installs passed); attach and remove still run in one resolver call.
- [ ] Findings triaged. If any fix ships: tests and lint again, re-run the affected clean-install checks, tag submission-3 and deploy production from it. The video is recorded from the last tag.

### 3. Video day
- [ ] Production AI confirmed on (from step 1); production is running the last submission tag.
- [ ] Reset demo on jsgh; record from docs/video-script.md; under 5 minutes (target 3); no third-party trademarks, music or AI model names.
- [ ] 8 screenshots and the blocked-Done thumbnail from the same version, captions from video-script.md.
- [ ] Uploaded to YouTube as unlisted for review. Switch that same video to public before submitting, so the link does not change.

### 4. Content and submission (by Dec 19)
- [ ] 2 or 3 developer quotes, with permission to name them, in Inspiration.
- [ ] claimcheck repo (github.com/Kadaru242003/claimcheck) is public and its README shows the exact numbers quoted (5/36, 8/36, 58/102, 61/101, 530 runs, the test-data exploit). Checked Dec 2: public, README matches, local main equals origin. Recheck.
- [ ] Every number identical across video, write-up, bonus write-up and testing instructions.
- [ ] No AI model or provider names anywhere in the write-up, video or screenshots.
- [ ] Bonus write-up matches the Best Agents rule wording.
- [x] Testing instructions: installation link added, "Draft" line removed, Rovo Studio steps confirmed (checked Dec 2).
- [ ] Story pasted into Devpost once; tagline, screenshots, thumbnail and video link added; video switched to public.
- [ ] Submitted by Dec 19; edits allowed until Dec 22, 12:00 PM PT.

### After submission
- [ ] App, installation link and LLM keep working through Feb 15 (check weekly).
- [ ] CI token revoked only after Feb 15.

Note on dates: item 6 of the rules review says keep the LLM on through Feb 3 (end of judging); item 2 says everything must work through Feb 15 (winner verification). Recommendation: keep it on through Feb 15. Expected cost is a few dollars, and the per-site cap still applies.
