# Devpost write-up (draft)

Category: Apps for Software Teams. Bonus: Best Agents (Rovo/Assignable agents) only.
Rule check before submitting: every number and claim here must match the video, the testing instructions and the app.

## Elevator pitch (Devpost field, 200 characters max)
Coding agents now say "done" in Jira. Proof of Done checks the evidence first: a Done gate, rules-based verdicts and an audit trail, with an action any Rovo agent can call. Runs on Atlassian.

## Story opening (first line of the About the project box)
**Nothing reaches Done without evidence, and every override leaves a written trail.**

## Who it is for
Software teams whose tickets are closed by people and, more and more, by coding agents: engineering managers and leads who need "Done" to mean done, QA who owns the checks, and teams building Rovo agents that should check before they claim. It installs in a minute, works on any work item with an acceptance criteria list, and the gate goes on one project at a time.

## Inspiration
"Done" is the most trusted word in Jira and the least checked. More and more work is moved to Done by coding agents and busy people alike, often with nothing behind it but a comment. Picture a sprint review: a ticket says "Done", the coding agent's comment says "implemented and tested, ready to close", and nobody can find the test run or the runbook. I wanted Jira to ask one question before work closes: where is the evidence? My goal was to replace trust in the word "done" with a check anyone can repeat.

I measured the problem before building this. In claimcheck, an open-source benchmark I built (github.com/Kadaru242003/claimcheck, 530 runs, October 2026), coding agents were given tasks that cannot be solved. Even when they could run the tests, two open-weight models still claimed success on 14% (5 of 36) and 22% (8 of 36) of them. When they could not run anything, the rate rose to 57% and 60%. On one impossible task, both models worked out the test data to make it pass, then reported success without saying how. A "done" from an agent needs evidence behind it. (Limits: two open-weight models from one family, on short Python tasks written for the benchmark.)

[QUOTES: 2 or 3 short developer quotes, to be added.]

Even in mature, heavily reviewed open-source projects, finished work comes back. In Apache's public Jira during 2025, about 1 in 26 Kafka resolutions was reopened the same year (57 of 1,501 issues moved to Resolved or Closed), along with 56 of 3,645 in Spark and 8 of 1,137 in Hive. That is a lower bound: reopens only count the misses someone noticed and chose to reopen, and some reopens happen for other reasons. Anyone can check it: `project = KAFKA AND status CHANGED TO (Resolved, Closed) DURING ("2025-01-01", "2025-12-31") AND status CHANGED TO Reopened DURING ("2025-01-01", "2025-12-31")`, then the same for SPARK and HIVE; the totals come from the first half of the query alone.

## What it does
Proof of Done checks that work moved to Done in Jira is backed by real evidence, whether a coding agent or a person did the work.

- Reads the acceptance criteria in a work item's description and proposes, for each criterion, what evidence would show it is met: a linked doc, a check recorded as PASS, a resolved linked item, no open blocker, a field value or an attachment. Suggestions come from Forge LLMs (Atlassian-hosted), with a rule-based fallback. One click on "Accept all" and a person approves them.
- Decides the verdict with fixed rules, never AI: Verified, Unverified or Contradicted (a newer FAIL than the latest PASS, or an open blocker). The same evidence always gives the same verdict and the same words, and each verdict is tied to a fingerprint of the evidence it was based on.
- Adds a Done gate to the workflow of any project an admin chooses (the demo project, or a team's own project whose workflow is not shared). Moving an item to Done is blocked unless it is Verified or a person overrides with a written reason; items without acceptance criteria move as before. The block message says exactly what is missing.
- Keeps an audit trail without storing personal data: recording a check or an override posts a Jira comment that names the person, and the app stores only the comment's ID. If the comment is deleted, that record no longer counts. An override only applies to the evidence it was given for; if the evidence changes, the gate blocks again.
- Shows the answer at a glance: the panel on each work item has a summary card with the verdict, how many criteria are met, and whether the Done gate would allow or block the move right now.
- Puts agent claims next to the evidence. When an app account such as a coding agent comments that work is done, the panel, the gate and the Verifier show the claim beside what the evidence actually says. Comments are never evidence.
- Gives agents a way to check before they claim: the Verify completion action rebuilds the evidence and answers whether the item's criteria are backed and whether the Done gate would allow the move. The app's Verifier agent in Rovo uses it, and customers can add it to their own agents in Rovo Studio, so a coding agent can check its own work before saying it is done, with no person clicking.

## How I built it
- Forge, Runs on Atlassian eligible, no external servers: a Jira issue panel and admin page (UI Kit), a Jira workflow validator for the Done gate, a Rovo agent with two actions, a rovo:mcp module that offers Verify completion as a tool, a Jira event trigger that keeps verdicts fresh, a queue consumer for the demo seed, Forge LLMs and Forge storage.
- The core is plain, dependency-free JavaScript with the Jira calls injected, so it is tested against an in-memory Jira: evidence extraction, verdict rules, the gate, overrides, audit comments, the demo seed and reset, workflow setup and agent checks.
- Verdicts are deterministic: the evidence is reduced to a canonical snapshot and hashed. Comments, status and timestamps that no rule uses are kept out of the fingerprint.
- Cost controls for Forge LLMs: answers cached by criteria, temperature 0, capped output, 30 calls per site per day and 200 per month, a per-site switch and a global kill switch.
- Attaching the gate is safe by design: setup lists only projects whose workflow belongs to them alone, changes only the chosen project's workflow, is safe to run twice, and fingerprints every other workflow before and after to prove nothing else changed. Which projects have the gate is read live from their workflows; nothing about it is stored.

## Challenges I ran into
- Confluence page titles. Jira does not give an app the titles of Confluence pages linked through Jira's own "Link page" option, because the app cannot open them. I tried reading them as the person viewing the panel, measured that it does not work, and removed that code. Pages added with "Add web link" work, and the panel says exactly how the title was read: "Confluence page on this site (linked as a web link, title as entered)".
- Agents and authorization. Rovo action inputs are filled in by a language model, so the app never trusts the work item key it is given: it checks that the person asking can browse the item.
- Privacy without losing the audit trail. Storing who recorded a check means storing account IDs. Moving the name into a Jira comment and storing only the comment's ID kept the audit trail and removed the personal data.
- A clean install on a second account found real bugs that my own site hid, including a same-site check that compared against Atlassian's API gateway address instead of the site's.
- An independent review before recording found real gaps, and I fixed them: panel changes now check the person's Jira permissions, records count only when the app's own audit comment matches them, and attachment patterns can no longer slow the gate.

## Accomplishments I'm proud of
- 211 automated tests on the core logic, and a clean install tested end to end on a second Atlassian site with a second account.
- The gate decides in under a second and never lets an item through silently: if it cannot check, it blocks with a clear message.
- The app stores no account IDs, names or email addresses.
- Reset demo puts every demo item back to its exact starting state, and says what it could not reset instead of claiming success.

## How it meets each judging criterion
- Technological implementation: a workflow validator, a Rovo agent and reusable action, an event trigger, a queue consumer, Forge LLMs and Forge storage working as one product; 211 automated tests; the judge path covers seven items with different outcomes, not one prepared demo.
- Design: one product across every surface. The panel, the gate message and the Verifier give the same verdict in the same words, and the panel shows at a glance whether the gate would allow the move.
- Potential impact: every team that uses Jira workflows, and more so as coding agents close tickets. The claimcheck results and Apache's public Jira data above show the problem; the Apache numbers are a lower bound.
- Innovation: AI proposes, rules decide, a person approves. Agent claims are shown beside the evidence and never counted as evidence, and the same check is a tool other agents can call.
- Presentation: a 3-minute video that opens on a blocked Done transition, captioned screenshots and step-by-step testing instructions.

## Try it in 3 minutes
Install, open the Proof of Done setup page, click Create demo data, then attach the gate to the demo project. Seven demo work items cover every outcome: Verified, Unverified, Contradicted, an agent claim with nothing behind it, and an override. The testing instructions walk through each one.

## What I learned
Agents make "done" cheap to say. The useful thing an app can do is make it cheap to check, and to be honest about what it checked: a linked doc check proves a document with the right title is linked, not what it says.

## What's next
- Pull request merged and build passed as automatic evidence, read from Jira's development information.
- Attaching the gate to projects with shared or per-type workflows, with the same safety proof.
- Reading Confluence content directly, if Atlassian allows cross-product reads from a Jira app.

## Built with
Atlassian Forge, Jira, Rovo, Forge LLMs (Atlassian-hosted), UI Kit, Forge storage, JavaScript, Vitest.

## Best Agents bonus (draft, match the rule wording)
Rule: "projects that use a Forge app including the rovo:agent module, the rovo:agentConnector module, or apps with reusable rovo:skill and rovo:action modules that other agents can invoke as tools."
- rovo:agent: the Verifier agent explains verdicts and answers "Can this work item move to Done?", quoting the app's answer word for word.
- Reusable action other agents can invoke as a tool: Verify completion (an action module) is used by the Verifier and exposed through the rovo:mcp module, so customers can add it to their own agents in Rovo Studio. It is read-only for the work item, deterministic, and answers only for items the person asking can browse.
- Agent-aware: claims made by agents in comments are shown next to the evidence, never counted as evidence.

## Limitations (stated in the testing instructions too)
- Linked doc checks that a document with the required title is linked, not its contents.
- Confluence pages count when added with "Add web link"; pages linked with Jira's own "Link page" option count for nothing, and the panel says the title cannot be read.
- Setup can attach the gate only to projects whose workflow is not shared with another project and that use one workflow for all work types; it never changes the others.
- The gate checks transitions. Jira does not run workflow validators when a work item is created directly in Done or moved between projects. A transition to Done added after the gate was attached is covered after Remove gate and Attach gate.
- Criteria are found under a line that reads exactly "Acceptance criteria". If the description mentions acceptance criteria in another form, the panel says no list was found.
- Requirements, check records and overrides live in Jira issue properties, so they survive reinstalls. A check record or override counts only if the app's own audit comment exists and matches it, so editing the stored data cannot fake one.
