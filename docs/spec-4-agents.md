# Spec 4: agents (S2 reusable verify-completion, S1 agent claims)

Status: built Dec 1 (Batch 2). Pre-approved scope: no new permissions or scopes, no new stored data, verdict rules unchanged.

## S2: verify-completion, a check any agent can call
- New Rovo action `verify-completion` (GET). Input: a work item key. It rebuilds the evidence now with the same fixed rules as the panel and the gate (no AI) and returns, as plain text an agent can show as is:
  - the verdict and whether moving to Done would be allowed (the same decision the Done gate makes),
  - which acceptance criteria are and are not backed by evidence, with the reason for each,
  - a valid override (who, when, why) if there is one, and an agent's claim if there is one (S1).
- It does not change the work item. It refreshes the app's own stored verdict, like the panel does.
- Reuse: the Verifier agent uses it ("Can this work item move to Done?"), and the `rovo:mcp` module exposes it as a tool that customers can add to their own agents in Rovo Studio. Atlassian lists `rovo:mcp` as Preview and no extra scopes are needed. From Jan 5, 2027, deployments of apps with `rovo:mcp` need `app.rovo` metadata; we do not deploy after the deadline, so this does not affect judging.
- Authorization: Atlassian warns that action inputs are filled in by a language model and must never be used for authorization. Both Rovo actions now take the person from the invocation context and check, as the app, that this person can browse the work item (`/rest/api/3/user/permission/search` with BROWSE_PROJECTS). No access: "You do not have access to KEY, or it does not exist." No per-user consent is needed.
- Same fix for the panel: its server functions now take the work item key from Jira's context for the panel, not from the browser, so nobody can ask the panel about an item they are not looking at.

## S1: agent claims shown next to the evidence
- A comment from an app account (for example a coding agent) that says the work is done, complete, fixed, merged, resolved, shipped, implemented or ready to close is an agent claim. The app's own audit comments are excluded. Comments from people are not claims.
- The panel shows an "Agent claim" box: "An agent said this is done, but the evidence does not back it: 0 of 2 criteria." (or "and the evidence backs it" when Verified), the claim text and date, and "Comments are never evidence. The verdict comes from the evidence below."
- The Done gate's block message starts with "An agent said this is done, but the evidence does not back it." when there is a claim. verify-completion and the Verifier include the claim line.
- Display only: the claim is read live from Jira comments, never stored, never part of the evidence fingerprint, and never changes a verdict.
- If comments cannot be read, audited check records and overrides do not count (fail closed) and no claim is shown.

## Tests
- verify-completion: refuses people who cannot browse the item, missing user, unknown item and bad keys; reports blocked with what is missing; matches the gate for overrides; makes no writes to the work item; same words for the same evidence.
- S1: an app comment claiming done is shown and leaves the hash and verdict unchanged; people's comments, app comments without a claim and audit comments are ignored; the gate and verify-completion mention the claim; unreadable comments fail closed.

## Dec 1 checks
- Rovo Studio (dev site): Tools, category "proof-of-done", shows "Verify completion (development)". The rovo:mcp module is kept because the Studio case works. Third-party MCP clients are not tested and are not claimed anywhere.
- app.rovo added to the manifest (tag pod, description and keywords within limits), as required for apps with rovo:mcp.
- Dec 1, dev site, Best Agents case proven: the Verifier answered "Can PODEMO-6 move to Done?" with the full verify-completion text (blocked, agent claim, missing evidence) and "Can PODEMO-999 move to Done?" with "You do not have access to PODEMO-999, or it does not exist." A customer-built agent ("Done checker", Rovo Studio, Start from blank, tool Verify completion added) called the tool and answered correctly (blocked, the agent's claim, both criteria without evidence, the override option). Studio's AI builder could not find the tool when asked to; the manual "Start from blank" editor could.
- Dec 1: Verifier prompt tightened to add nothing of its own (it had added its own next-step lines); verify-completion and get-verdict now say "Accept the suggested evidence in the Proof of Done panel first." when no requirement is accepted.
- Dec 2, production (jsgh, second account, clean install, version 2.16.0): Rovo Studio, Create an agent, Start from blank, Tools search "proof-of-done" listed "Verify completion"; added it to "Done checker" and asked "Can PODEMO-6 move to Done?". Answer: blocked, verdict Unverified, the agent claim, both criteria with no accepted requirement, accept the suggested evidence first, or override with a written reason. rovo:mcp is tested on production; keep it.
