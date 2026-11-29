# Proof of Done: testing instructions (draft)

Draft for the Devpost submission. The installation link is added on Dec 1, after the clean-install test on a second site.

## 1. Install
1. Open the installation link: [added Dec 1].
2. Choose your Jira site and accept the permissions.

## 2. Set up (about 2 minutes)
1. In Jira, open Settings (gear icon), then Apps, then "Proof of Done setup" in the left menu.
2. Click "Create demo data". This creates the project "Proof of Done Demo" (key PODEMO) with 7 demo work items and 2 helper items. The page updates by itself while it runs.
3. Under "Done gate", click "Attach gate". The page confirms the gate is attached and shows "Other projects unchanged: N workflows checked". The gate is added only to the Proof of Done Demo project's workflow. If that workflow is shared with any other project, setup changes nothing and explains why.

## 3. Try it
Open each item in PODEMO. In the Proof of Done panel, click "Accept all", then try to move the item to Done.

| Item | Scenario | What you should see |
|---|---|---|
| Checkout: save cards for later | All evidence present | Verified. Moves to Done. |
| Search: results under 200 ms | Latest load test is FAIL | Contradicted. Blocked, with the reason. |
| Billing: invoice as PDF | Open blocker bug | Contradicted. Blocked. Resolve the blocker or remove the link and the verdict updates by itself. |
| Notifications: weekly email digest | A comment claims done | Unverified. Comments are never evidence. |
| Login: rate limit failed attempts | No security review | Unverified. Blocked. Type a reason under Override, then it moves to Done and a comment records who and why. |
| Export: download report as CSV | No runbook linked | Unverified. Link a page whose title contains "runbook" (a Confluence page or any web link), click Re-check, and it becomes Verified. |
| Profile: avatar upload | Two of three criteria met | Unverified. Click Record PASS on the accessibility check to complete it. |

"Ask Verifier" in the panel opens the Verifier agent in Rovo, which reports the stored verdict word for word.

## 4. Rules the gate follows
- The gate checks only work items that have an acceptance criteria section in the description. Items without one have nothing to verify and pass; the panel shows "No acceptance criteria to verify". The two helper items in PODEMO pass for this reason.
- If an item's acceptance criteria section is removed after its evidence was set up, the gate blocks it until the section is restored or someone overrides with a reason.
- An override is valid only for the evidence it was given for. If the evidence changes afterwards, the gate blocks again and says the override no longer applies.
- Recording a check or an override posts an audit comment that names the person. The app stores only the comment's ID, never account IDs or names. If an audit comment is deleted, its check record or override no longer counts.
- If Proof of Done cannot check an item (for example Jira is unavailable), the gate blocks with a clear message. It never lets an item through silently.
- Verdicts come from fixed rules, so the same evidence always gives the same verdict. AI only suggests which evidence to require, and a person accepts it.

## 5. Run it again
On the setup page, click "Reset demo". It puts the 7 demo items back to their starting state: Backlog, the seeded text, links and check records, no accepted requirements and no overrides. Links added during your test are removed. If something cannot be reset (an attachment, a change to a helper item, a link to another project), the page lists exactly what to fix by hand.

## 6. AI suggestions
Suggestions use Forge LLMs (Atlassian-hosted). Only the work item summary, the acceptance criteria text and the names of this site's link types are sent. Limits: 30 requests a day and 200 a month per site. You can turn AI suggestions off on the setup page; rule-based suggestions are used instead.

## 7. Before uninstalling
1. On the setup page, click "Remove gate". All PODEMO items can then move to Done freely.
2. If you already uninstalled: in Jira, open Settings, then Work items, then Workflows. Open "Software Simplified Workflow for Project PODEMO", select the Done transition, open its validators, delete "Proof of Done gate" and update the workflow. Other projects are not affected, because the gate was only ever added to this one workflow.
