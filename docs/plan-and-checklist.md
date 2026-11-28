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

## Pre-submission checklist
- [ ] Production deployed from the tagged commit; forge eligibility says eligible.
- [ ] Installation link created from production and tested on a clean install.
- [ ] Production LLM kill switch ON (LLM_ENABLED=true in production, redeployed). Keep it on through Feb 15 (see note).
- [ ] Per-site cap active in production: logs show the counter and cap state after a test call.
- [ ] Payment method on the Developer Space, valid through Feb 2027.
- [ ] Seed on a fresh install gives PODEMO "Proof of Done Demo" and the 7 planned verdicts.
- [ ] Panel verified on at least 3 of the site's own demo issues (not PODEMO), shown in the video.
- [ ] AI agreement on all seeded criteria is 100% in the live check (video shows "AI suggested" on every line).
- [ ] Testing instructions cover: install, seed, attaching the gate to a workflow, the optional Confluence step, the seeded-items disclosure.
- [ ] Repo public, history scanned for secrets, demo pages live on GitHub Pages.
- [ ] Video under 5 minutes (target 3), public on YouTube, no third-party trademarks or music.
- [ ] Every number identical across video, write-up and bonus write-up.
- [ ] Bonus write-up for Best Agents matches the rule wording.
- [ ] CI token revoked only after Feb 15.

Note on dates: item 6 of the rules review says keep the LLM on through Feb 3 (end of judging); item 2 says everything must work through Feb 15 (winner verification). Recommendation: keep it on through Feb 15. Expected cost is a few dollars, and the per-site cap still applies.
