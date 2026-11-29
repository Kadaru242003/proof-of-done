# Write-up notes (carry into the Devpost write-up)

## Limitations
- Linked doc checks that a document with the required title is linked, not its contents.
- Confluence page titles: the app has no Confluence access, so it reads a doc's title from the Jira link itself. For a Confluence page added with "Add web link", that is the link text the person typed, and the panel labels it "Confluence page on this site (linked as a web link, title as entered)". For a page linked through Jira's own "Link page" option, Jira does not give the app the title, so that link counts for nothing and the panel says the title cannot be read.
- The Done gate is attached only to the demo project's workflow. Attaching it to other projects is not automated.
