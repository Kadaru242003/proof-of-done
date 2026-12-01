# Write-up notes (carry into the Devpost write-up)

## Limitations
- Linked doc checks that a document with the required title is linked, not its contents.
- Confluence page titles: the app has no Confluence access, so it reads a doc's title from the Jira link itself. For a Confluence page added with "Add web link", that is the link text the person typed, and the panel labels it "Confluence page on this site (linked as a web link, title as entered)". For a page linked through Jira's own "Link page" option, Jira does not give the app the title, so that link counts for nothing and the panel says the title cannot be read.
- The Done gate is attached only to the demo project's workflow. Attaching it to other projects is not automated.

## For the Best Agents bonus (facts to use, check the rule wording before writing)
- Verify completion is one reusable action: the Verifier agent uses it, and the rovo:mcp module offers it as a tool for customers' own Rovo Studio agents. It answers whether a work item's criteria are backed by evidence and whether the Done gate would allow the move, without changing the item.
- Agent claims: when an app account (for example a coding agent) comments that work is done, the panel, the gate and the Verifier put that claim next to what the evidence shows. Claims never count as evidence.
- Authorization: agents only get answers about work items the person asking can browse; the app never trusts the work item key an agent passes for that.
