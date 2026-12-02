# Video script (target 3:00, hard limit under 5:00)

Rules: open on the blocked Done transition (the product working in the first 5 seconds), say the guarantee line early, keep every number identical to the write-up. No third-party trademarks or music. Captions on. Record on the production install with AI suggestions on, after Reset demo.

Guarantee line: "Nothing reaches Done without evidence, and every override leaves a written trail."

Thumbnail: the blocked Done transition on PODEMO-6 (the gate message on screen), with the title "Proof of Done".

| Time | Screen | Voice-over |
|---|---|---|
| 0:00 | PODEMO-6. Drag it to Done. Blocked: "An agent said this is done, but the evidence does not back it..." | "A coding agent said this ticket is done. Jira just refused to close it." |
| 0:07 | Scroll to the agent's comment: "Coding agent update: implemented and tested, ready to close." Then the panel: Agent claim box, 0 of 2 criteria. | "Proof of Done checks the evidence, not the claim. Nothing reaches Done without evidence, and every override leaves a written trail." |
| 0:20 | Title card: Up to 22% false done claims on impossible tasks, even with tests (claimcheck, 530 runs), then the Kafka line (1 in 26, lower bound). No model names. | "In my own benchmark, coding agents claimed they'd finished impossible tasks up to 22% of the time, even when they could run the tests. And even in mature, heavily reviewed projects like Kafka, about 1 in 26 resolutions was reopened the same year, counting only the misses someone noticed. As agents close more tickets, someone has to check." |
| 0:35 | PODEMO-6: click Accept all. AI suggested on every line. | "It reads the acceptance criteria and proposes evidence for each one. Forge LLMs suggest, a person approves with one click." |
| 0:50 | PODEMO-5: Contradicted, FAIL newer than PASS. Record PASS. Verified. Move to Done: allowed. Audit comment appears. | "Verdicts come from fixed rules, never AI. A newer PASS wins, it can close, and the check is a Jira comment that names the person. The app stores no account IDs." |
| 1:20 | PODEMO-8: blocked, override with a reason, moves to Done. Then record FAIL: blocked again, "override no longer applies". | "People can override with a written reason, but only for the evidence they saw." |
| 1:45 | PODEMO-4: Add web link to the Export runbook page, Re-check, Verified, label "Confluence page on this site (linked as a web link, title as entered)". | "Docs count when they are linked, and the panel says exactly how it read the title." |
| 2:05 | Ask Verifier: "Can PODEMO-6 move to Done?" Answer quoted word for word. | "Agents can ask before they claim. Verify completion gives the same answer as the gate." |
| 2:20 | Rovo Studio: the Verify completion tool on a custom agent. | "Any team can add the same check to their own agents." |
| 2:30 | A work item in another project with an Acceptance criteria list: panel works there too. | "It works on any work item, not just the demo." |
| 2:40 | Setup page: the Done gate list, Attach gate on a real project, "Other projects unchanged", Reset demo. | "Teams can put the gate on their own projects. Setup changes only the project you choose and proves nothing else changed." |
| 2:55 | Panel, Verified. Guarantee line on screen. | "Proof of Done. Nothing reaches Done without evidence." |

## Screenshots (Devpost gallery, in this order, each with its caption)
1. Blocked Done transition on PODEMO-6. "Moving to Done is blocked, and the message says exactly what is missing."
2. Panel summary card on PODEMO-5 after Accept all (Contradicted). "Verdicts come from fixed rules: a newer FAIL than PASS means not done."
3. Panel with AI-suggested evidence on PODEMO-6. "Forge LLMs suggest evidence for each criterion; a person accepts it."
4. Agent claim box on PODEMO-6. "When an agent says done, the claim sits next to what the evidence says."
5. Override form and the audit comment on PODEMO-8. "Overrides need a written reason and leave a comment that names the person."
6. Verifier in Rovo Chat answering "Can PODEMO-6 move to Done?". "Agents can check before they claim."
7. Setup page, Done gate list. "Attach the gate to any eligible project; setup proves no other workflow changed."
8. Custom Rovo Studio agent using Verify completion. "Any team's own agent can call the same check."
