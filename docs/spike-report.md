# Spike report (Nov 28, 2026)

Path: B. AI proposes, rules decide, a human approves. Forge LLMs (Atlassian-hosted) for bulk suggestions only.

| Check | Result | Evidence |
| --- | --- | --- |
| C1 Rovo agent from a transition | Fail (expected) | No backend API to invoke Rovo. Path B, as pre-agreed. |
| C1b Silent Rovo suggestions in the panel | Fail | Same cause. Forge LLMs chosen, with caps (approved). |
| C2 Done gate | Pass | Blocks on BLOCK, allows on PASS, blocks stale evidence after a new comment, allows a human override with a recorded comment. Status changes do not invalidate the verdict. |
| C2b Gate latency | Pass | 408 to 660 ms per gate run (forge logs). |
| C3 One-click company-managed project | Pass | Created as the app in 5.6 s. Gate attaches to its simplified workflow. One click fired 3 create calls: setup must be idempotent. |
| C4 Evidence inventory | Done | All software projects company-managed. Dev info empty (S5 dropped). Confluence has 157 pages. |
| C5 Verifier agent | Pass | rovo.open opens the Verifier with a pre-filled prompt; it reports the stored verdict exactly. |
| C6 Seeding | Partial | Jira issues, comments, links: pass (about 3 s). Confluence from a Jira module: 401 "scope does not match" on every route, including after adding app.compatibility and a clean reinstall. |
| C7 Runs on Atlassian | Pass | Versions 2.0.0 to 2.3.0 all eligible. |

Bugs found and fixed:
- UI Kit TextArea with a value prop drops keystrokes. Use it uncontrolled.
- Calling Confluence as the user from a Jira page loops on the consent screen. Do not use asUser for cross-product calls.

Decisions that follow:
1. No cross-product API calls in the MVP. "Linked page" evidence is read from Jira's own remote links (a link whose title matches the requirement). Linking a Confluence page with Jira's native "Link Confluence page" creates such a link, so real Confluence evidence still works.
2. Lost: checking that a page was updated after work started.
3. Seed links use stable public URLs (the project's own docs). The demo video shows linking a real Confluence page through Jira's native UI.
4. Setup must be idempotent and disable its button while running.
5. Open question to post on the developer forum (tag codegeist-2026): cross-product Confluence calls from a Jira module. If Atlassian answers in time, Confluence freshness checks come back as a stretch item.
