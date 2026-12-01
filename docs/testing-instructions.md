# Proof of Done: testing instructions

Proof of Done checks that work moved to Done has real evidence behind it, whether a coding agent or a person did the work. Setup takes about 2 minutes, the short path 3 minutes, and the full walkthrough about 10.

## 1. Install
You need Jira admin rights on the site.
1. Open the installation link given in the Devpost submission ("URL to an installation link").
2. Choose your Jira site and accept the permissions.

## 2. Set up (about 2 minutes)
1. In Jira, click the gear icon at the top right, then Apps. In the left menu, under Apps, click "Proof of Done setup".
2. Click "Create demo data". It takes about 30 seconds and the page updates by itself. This creates the project "Proof of Done Demo" (key PODEMO) with 7 demo work items (PODEMO-3 to PODEMO-9) and 2 helper items (PODEMO-1 and PODEMO-2).
3. Under "Done gate", click "Attach gate" next to PODEMO. The page confirms it and shows "Other projects unchanged: N workflows checked". The list under "Done gate" shows every project whose workflow belongs to that project alone; projects that share a workflow, use different workflows per work type or are team-managed are counted but never changed.

## Opening the Proof of Done panel
On a work item, click the Apps button under the title (the hexagon icon, next to the + button), then "Proof of Done". Do this once per work item; after that the panel stays open on that item, below Linked work items.
If "Proof of Done" is not in the Apps list, reload the page. If it is still missing, check that the app is installed on this site (Settings, Apps, Manage apps).

## 3. The 3-minute path
1. Search, PODEMO-5. Open the panel and click "Accept all". The verdict is Contradicted because the latest load test is FAIL. Try to move it to Done: the gate blocks it and says why.
2. Login, PODEMO-8. Click "Accept all": Unverified, no security review. Moving to Done is blocked. Type a reason under Override and click Override. Now it moves to Done, and a comment records who overrode it and why.
3. Export, PODEMO-4. Click "Accept all": Unverified, no runbook linked. Link a page with "runbook" in its title (see "Linking a runbook" below), click "Re-check", and it becomes Verified.

## 4. All seven demo items
For each item: open the panel, click "Accept all", then try to move it to Done.

| Key | Item | Scenario | What you should see |
|---|---|---|---|
| PODEMO-3 | Checkout: save cards for later | All evidence present | Verified. Moves to Done. |
| PODEMO-4 | Export: download report as CSV | No runbook linked | Unverified. Link a runbook, click Re-check: Verified. |
| PODEMO-5 | Search: results under 200 ms | Latest load test is FAIL | Contradicted. Blocked, with the reason. Click Record PASS on the load test: the newer PASS wins and it becomes Verified. |
| PODEMO-6 | Notifications: weekly email digest | An agent's comment claims done | Unverified. The panel shows the agent's claim next to the evidence: "An agent said this is done, but the evidence does not back it: 0 of 2 criteria." Comments are never evidence. |
| PODEMO-7 | Billing: invoice as PDF | Open blocker bug (PODEMO-2) | Contradicted. Blocked. Move PODEMO-2 to Done or remove the link, and the verdict updates by itself. Move PODEMO-2 back to Backlog afterwards. |
| PODEMO-8 | Login: rate limit failed attempts | No security review | Unverified. Blocked until someone overrides with a written reason. |
| PODEMO-9 | Profile: avatar upload | Two of three criteria met | Unverified. Click Record PASS on the accessibility check: Verified. |

"Ask Verifier" in the panel opens the Verifier agent in Rovo, which reports the stored verdict word for word. If Rovo asks which agent to use, choose Verifier.

## Agents: check before claiming done
- Ask the Verifier "Can PODEMO-6 move to Done?". It calls the "Verify completion" action, which rebuilds the evidence now and answers with the verdict, what is and is not backed by evidence, and whether the Done gate would allow the move. It does not change the work item.
- Your own agents can use the same check: open Rovo Studio from the app switcher (the grid icon at the top left), click Agents, then "Create an agent", then "Start from blank". Give it a name and instructions such as "Before saying a Jira work item is done, call Verify completion and show its answer". In the Tools row, add "Verify completion" from the proof-of-done app. Click Test at the top and ask "Can PODEMO-6 move to Done?". It does not need to be published. (In Studio, Tools, then the "proof-of-done" category, lists the tool too.)
- Both only answer for work items the person asking can see.

### Linking a runbook (PODEMO-4)
If your site has Confluence:
1. In Confluence, click Create, then Page. Title it "Export runbook", type any line of text and click Publish. Copy the page address from the browser.
2. On PODEMO-4, click the + button under the title, then "Add web link". Paste the page address into URL, type "Export runbook" as the link text, and click Link.
3. In the Proof of Done panel, click "Re-check". It shows "Export runbook, Confluence page on this site (linked as a web link, title as entered)", and the item is Verified.

Use "Add web link", not Jira's own "Link page" option: Jira does not give apps the titles of Confluence pages linked that way, so the panel would say the title cannot be read.

Without Confluence, any web page works: use "Add web link" with any URL and the link text "Export runbook".

## 5. Try it on your own work item
The panel works on work items in any project, not just the demo.
1. Open any work item and add this to its description:
   Acceptance criteria
   1. Docs updated
   2. No open blocker bugs
2. Open the Proof of Done panel and click "Re-check". It suggests evidence for each criterion. Click "Accept all" and see the verdict.
3. The Done gate is attached only to the Proof of Done Demo project, so your own projects are never blocked. On your own items the panel reports the verdict without blocking anything.

## 5b. Try the gate on one of your own projects (optional)
On the setup page, the Done gate list also shows your own projects that can take the gate (on a fresh demo site, usually a few software projects). Click "Attach gate" next to one, add an "Acceptance criteria" list to one of its work items, and try to move that item to Done. Work items without an acceptance criteria section move to Done as before, so the rest of that project is not affected. Click "Remove gate" next to the project when you are done.

## 6. Rules the gate follows
- The gate checks only work items that have an acceptance criteria section in the description. Items without one have nothing to verify and pass, and the panel shows "No acceptance criteria to verify". The two helper items pass for this reason.
- If an item's acceptance criteria section is removed after its evidence was set up, the gate blocks it until the section is restored or someone overrides with a reason.
- An override is valid only for the evidence it was given for. If the evidence changes afterwards, the gate blocks again and says the override no longer applies.
- Recording a check or an override posts an audit comment that names the person. The app stores only the comment's ID, never account IDs or names. If an audit comment is deleted, its check record or override no longer counts.
- If Proof of Done cannot check an item (for example Jira is unavailable), the gate blocks with a clear message. It never lets an item through silently.
- A linked doc requirement checks that a document with the required title is linked, not its contents.
- Verdicts come from fixed rules, so the same evidence always gives the same verdict. AI only suggests which evidence to require, and a person accepts it.

## 7. Run it again
On the setup page, click "Reset demo". It puts the 7 demo items back to their starting state: Backlog, the seeded text, links and check records, no accepted requirements and no overrides. Links and check records added during your test are removed. Comments stay. If something cannot be reset (an attachment, a change to a helper item, a link to another project), the page lists exactly what to fix by hand.

## 8. AI suggestions
Suggestions use Forge LLMs (Atlassian-hosted). Only the work item summary, the acceptance criteria text and the names of this site's link types are sent. Limits: 30 requests a day and 200 a month per site. When a limit is reached, or if you turn AI suggestions off on the setup page, rule-based suggestions are used and show as "Rule suggested".

## 9. Before uninstalling
1. On the setup page, click "Remove gate" next to every project marked "Attached". Their work items can then move to Done freely.
2. If you already uninstalled: in Jira, click the gear icon, then Work items, then Workflows in the left menu. For each project you attached the gate to, search for the project key, open its workflow (for the demo, "Software Simplified Workflow for Project PODEMO"), select the Done transition, open its validators, delete "Proof of Done gate" and update the workflow. Projects you never attached the gate to are not affected.
