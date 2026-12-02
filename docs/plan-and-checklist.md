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

## Pre-submission checklist (final order, Dec 14 to 19)
Code and app
- [ ] All tests pass; forge lint clean; forge eligibility says eligible for Runs on Atlassian.
- [ ] manifest.yml has app.rovo (tag, description up to 100 characters, keywords up to 50 characters combined), required for apps with rovo:mcp or rovo:skill modules. Enforced for deployments from Jan 5, 2027, the first day of judging, so any fix deployed during judging is blocked without it. Check it is in the final production deployment and that forge lint passes. (Present since Dec 1: tag pod, 3 keywords.)
- [ ] Production deployed from a tagged commit (git tag submission-1, pushed).
- [ ] Production LLM kill switch ON: forge variables set --environment production LLM_ENABLED true, then forge deploy --environment production. Keep it on through Feb 15.
- [ ] Per-site cap active in production: logs show an "evt":"llm" line with the counter after one live suggestion.
- [ ] Payment method on the Developer Space valid through Feb 2027.
- [ ] Spike app (proof-of-done-spike) uninstalled from the dev site and deleted from the developer console.

Repo and hosting
- [ ] History scanned for secrets (gitleaks or trufflehog on the full history); npm audit reviewed.
- [ ] Repo made public; GitHub Pages serving docs/ (demo pages and privacy.html load).
- [ ] Distribution details updated: privacy policy URL from the gist to the GitHub Pages page; support contact to the repo's Issues page.

Final clean install (one combined test, second account, fresh state)
- [ ] Installation link from production installs cleanly; seed gives PODEMO "Proof of Done Demo" and the 7 planned verdicts.
- [ ] AI suggested on every seeded line (100% agreement) with production LLM on.
- [ ] Gate attach, block, override, Reset, Remove and re-attach all pass.
- [ ] Verifier: "Can PODEMO-6 move to Done?" answered word for word; an unknown key answers "no access".
- [x] Verify completion added to a custom agent in Rovo Studio and answers (dev Dec 1, production jsgh Dec 2).
- [ ] Panel checked on at least 3 work items outside PODEMO.

Submission
- [ ] Testing instructions: installation link added, "Draft" line removed, Rovo Studio steps confirmed.
- [ ] Video under 5 minutes (target 3), public on YouTube, no third-party trademarks or music.
- [ ] Every number identical across video, write-up, bonus write-up and testing instructions.
- [ ] Bonus write-up matches the rule wording for the chosen bonus.
- [ ] Submitted by Dec 19; edits allowed until Dec 22, 12:00 PM PT.

After submission
- [ ] App, installation link and LLM keep working through Feb 15 (check weekly).
- [ ] CI token revoked only after Feb 15.

Note on dates: item 6 of the rules review says keep the LLM on through Feb 3 (end of judging); item 2 says everything must work through Feb 15 (winner verification). Recommendation: keep it on through Feb 15. Expected cost is a few dollars, and the per-site cap still applies.
- [ ] claimcheck repo (github.com/Kadaru242003/claimcheck) is public and its README shows the exact numbers quoted (5/36, 8/36, 58/102, 61/101, 530 runs, the test-data exploit). Checked Dec 2: public, README matches, local main equals origin. Recheck before submitting.
- [ ] No AI model or provider names anywhere in the write-up, video or screenshots (the claimcheck repo has them for anyone who wants specifics).
