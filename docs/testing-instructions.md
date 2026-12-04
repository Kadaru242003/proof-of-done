# Proof of Done: testing instructions

Proof of Done checks that work moved to Done has real evidence behind it, whether a coding agent or a person did the work. Setup takes about 2 minutes, the short path about 3 minutes, and the full walkthrough about 10.

## 1. Before you start
- A Jira Cloud site with Jira Software (the demo project uses the software template).
- You are a Jira administrator on that site (you can open Jira settings with the gear icon).
- Rovo enabled on the site, for the Verifier agent in section 6. Everything else works without Rovo.
- Confluence is optional (see section 5).

## 2. Install and set up (about 2 minutes)
1. Open the installation link given in the Devpost submission ("URL to an installation link"). Choose your Jira site and accept the permissions.
2. In Jira, click the gear icon at the top right, then Apps. In the left menu, under Apps, click "Proof of Done setup".
3. Click "Create demo data". It takes 15 to 30 seconds and the page updates by itself. This creates the project "Proof of Done Demo" (key PODEMO) with 7 demo work items (PODEMO-3 to PODEMO-9) and 2 helper items (PODEMO-1 and PODEMO-2).
4. Under "Done gate", click "Attach gate" next to PODEMO. The page confirms it and shows "Other projects unchanged: N workflows checked". If PODEMO is not in the list yet, wait a few seconds; if it is still missing, reload the page.

The list under "Done gate" shows every project whose workflow belongs to that project alone. Projects that share a workflow, use different workflows per work type or are team-managed are counted but never changed.

## 3. Opening the Proof of Done panel
Open a work item, for example by going to `https://<your-site>.atlassian.net/browse/PODEMO-5`. Under the title is a row of small buttons; click the Apps button (the hexagon icon, next to the + button), then "Proof of Done". Do this once per work item; after that the panel stays on that item, below Linked work items.

If "Proof of Done" is not in the Apps list, reload the page. If it is still missing, check that the app is installed on this site (Settings, Apps, Manage apps).

To move a work item to Done, click its status button at the top right (it says "Backlog" on the demo items) and choose Done. If the gate blocks the move, Jira shows the reason in a message.

## 4. The 3-minute path
1. Open PODEMO-5 (Search: results under 200 ms). Open the panel and click "Accept all". The verdict is Contradicted because the latest load test is FAIL. Try to move it to Done: the gate blocks it and says why.
2. Open PODEMO-8 (Login: rate limit failed attempts). Click "Accept all": Unverified, no security review. Try to move it to Done: blocked. In the panel's Override box, type a reason of at least 10 characters (the Override button stays disabled until then) and click Override. A comment naming you appears under Activity. Now move it to Done again: it moves.
3. Open PODEMO-4 (Export: download report as CSV). Click "Accept all": Unverified, no runbook linked. Click the + button under the title, then "Add web link". Paste any web address, for example `https://kadaru242003.github.io/proof-of-done/`, type "Export runbook" as the link text and click Link. In the panel, click "Re-check": Verified.

## 5. All seven demo items
Start each item from Backlog. Open the panel, click "Accept all", then try to move it to Done. To start over, use "Reset demo" (section 9).

| Key | Item | Scenario | What you should see |
|---|---|---|---|
| PODEMO-3 | Checkout: save cards for later | All evidence present | Verified. Moves to Done. |
| PODEMO-4 | Export: download report as CSV | No runbook linked | Unverified. Link a runbook (below), click Re-check: Verified. |
| PODEMO-5 | Search: results under 200 ms | Latest load test is FAIL | Contradicted. Blocked, with the reason. After Accept all, click Record PASS on the load test: the newer PASS wins and it becomes Verified. |
| PODEMO-6 | Notifications: weekly email digest | An agent's comment claims done | Unverified. The panel shows the agent's claim next to the evidence: "An agent said this is done, but the evidence does not back it: 0 of 2 criteria." Comments are never evidence. |
| PODEMO-7 | Billing: invoice as PDF | Open blocker bug (PODEMO-2) | Contradicted. Blocked. Move PODEMO-2 to Done (or remove the link under Linked work items on PODEMO-7), then click Re-check on PODEMO-7. Move PODEMO-2 back to Backlog afterwards. |
| PODEMO-8 | Login: rate limit failed attempts | No security review | Unverified. Blocked until someone overrides with a written reason. |
| PODEMO-9 | Profile: avatar upload | Two of three criteria met | Unverified. After Accept all, click Record PASS on the accessibility check: Verified. |

### Linking a runbook with Confluence (PODEMO-4, optional)
1. In Confluence, click Create, then Page. Title it "Export runbook", type any line of text and click Publish. Copy the page address from the browser.
2. On PODEMO-4, click the + button under the title, then "Add web link". Paste the page address into URL, type "Export runbook" as the link text, and click Link.
3. In the Proof of Done panel, click "Re-check". It shows "Export runbook, Confluence page on this site (linked as a web link, title as entered)", and the item is Verified.

Use "Add web link", not Jira's own "Link page" option: Jira does not give apps the titles of Confluence pages linked that way, so the panel would say the title cannot be read.

## 6. Agents: check before claiming done
- In the panel, "Ask Verifier" opens the Verifier agent in Rovo chat. You can also click "Ask Rovo" at the top right, choose the Verifier agent (type @Verifier, or pick it from the agents list), and ask "Can PODEMO-6 move to Done?". It calls the "Verify completion" action, which rebuilds the evidence now and answers with the verdict, what is and is not backed by evidence, and whether the Done gate would allow the move. It does not change the work item.
- Your own agents can use the same check: open Rovo Studio from the app switcher (the grid icon at the top left), click Agents, then "Create an agent", then "Start from blank". Give it a name and instructions such as "Before saying a Jira work item is done, call Verify completion and show its answer". In the Tools row, click Add, search for "proof-of-done" and add "Verify completion". Click Test at the top and ask "Can PODEMO-6 move to Done?". It does not need to be published.
- Both only answer for work items the person asking can see.

## 7. Try it on your own work item
The panel works on work items in any project, not just the demo.
1. Open any work item and add this to its description: a line that reads exactly "Acceptance criteria", then a numbered or bulleted list under it, for example:
   Acceptance criteria
   1. Docs updated
   2. No open blocker bugs
2. Open the Proof of Done panel (if it was already open, click "Re-check"). It suggests evidence for each criterion. Click "Accept all" and see the verdict.
3. Unless you attach the gate to that project (7b), nothing is blocked there: the panel reports the verdict without blocking anything.

### 7b. Try the gate on one of your own projects (optional)
This needs a company-managed project. Jira's default for new projects is team-managed, and those are never listed; if the Done gate list shows no project besides PODEMO, skip this step.
1. On the setup page, click "Attach gate" next to one of your projects.
2. Add an "Acceptance criteria" list to one of its work items, open the panel and click "Accept all".
3. Try to move that item to Done: it is blocked until its evidence is in place or someone overrides. Work items without an acceptance criteria section move to Done as before.
4. Click "Remove gate" next to the project when you are done.

## 8. Rules the gate follows
- The gate checks only work items that have an acceptance criteria section in the description: a line reading "Acceptance criteria" followed by a list. Items without one have nothing to verify and pass, and the panel shows "No acceptance criteria to verify". The two helper items pass for this reason. If the description mentions acceptance criteria but no list is found under that exact heading, the panel says so.
- If an item's acceptance criteria section is removed after its evidence was set up, the gate blocks it until the section is restored or someone overrides with a reason.
- An override is valid only for the evidence it was given for. If the evidence changes afterwards, the gate blocks again and says the override no longer applies.
- Accepting evidence and recording checks need permission to edit the work item. An override needs permission to move it.
- Recording a check or an override posts an audit comment that names the person. The app stores only the comment's ID, never account IDs or names. A record counts only while its comment exists, only if the app posted that comment, and only if the comment matches the record. If an audit comment is deleted, its check record or override no longer counts.
- If Proof of Done cannot check an item (for example Jira is unavailable), the gate blocks with a clear message. It never lets an item through silently.
- A linked doc requirement checks that a document with the required title is linked, not its contents.
- Verdicts come from fixed rules, so the same evidence always gives the same verdict. AI only suggests which evidence to require, and a person accepts it.
- Known limits: Jira does not run workflow validators when a work item is created directly in Done or moved between projects, so the gate applies to transitions. If someone adds a new transition to Done after the gate was attached, click "Remove gate" and "Attach gate" again to cover it.

## 9. Run it again
On the setup page, once the demo data is ready, click "Reset demo". It puts the 7 demo items back to their starting state: Backlog, the seeded text, links and check records, no accepted requirements and no overrides. Links and check records added during your test are removed. Comments stay. If something cannot be reset (an attachment, a change to a helper item, a link to another project), the page lists exactly what to fix by hand.

## 10. AI suggestions
Suggestions use Forge LLMs (Atlassian-hosted). Only the work item summary, the acceptance criteria text and the names of this site's link types are sent. Limits: 30 requests a day and 200 a month per site. When a limit is reached, or if you turn AI suggestions off on the setup page, rule-based suggestions are used and show as "Rule suggested".

## 11. Before uninstalling
1. On the setup page, click "Remove gate" next to every project marked "Attached". Their work items can then move to Done freely.
2. If you already uninstalled: in Jira, click the gear icon, then Work items, then Workflows in the left menu. For each project you attached the gate to, search for the project key, open its workflow (for the demo, "Software Simplified Workflow for Project PODEMO"), select the Done transition, open its validators, delete "Proof of Done gate" and update the workflow. Projects you never attached the gate to are not affected.
