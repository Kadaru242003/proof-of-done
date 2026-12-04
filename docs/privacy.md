# Proof of Done privacy policy

Effective December 4, 2026. Proof of Done is an app for Jira built by Harshith Kadaru, an independent developer. Contact: kadaruharshith@gmail.com.

## Where the app runs
Proof of Done runs entirely on Atlassian's Forge platform. It declares no external servers or web addresses, so it cannot send your data anywhere outside Atlassian. The developer does not run any servers and receives no copy of your data.

## What the app stores
All of it is stored inside your own Atlassian site, in Jira issue and project properties or in the app's Forge storage, which Atlassian hosts.

- Accepted evidence requirements for a work item, for example "linked doc whose title contains docs".
- Check records: the check name, PASS or FAIL, the time, an optional link you enter, and the ID of the audit comment described below.
- Overrides: the written reason, the time, the verdict at that time, a fingerprint of the evidence, and the ID of the audit comment.
- Stored verdicts and their explanations, so the same evidence always shows the same words.
- Demo setup data for the Proof of Done Demo project, the result of the last Done gate change, the per-site AI setting, AI usage counters, and saved AI suggestions keyed by the criteria text, so the same criteria are not sent twice.

The app does not store account IDs, names or email addresses. Override reasons and check names are free text that people type, so avoid putting personal data in them.

## Demo project
"Create demo data" creates a Jira project named Proof of Done Demo. Jira makes the administrator who clicks the button its project lead; that is ordinary Jira project data, not stored by the app.

## Audit comments
When someone records a check or makes an override, the app posts a Jira comment on the work item that mentions that person. The comment is ordinary Jira data, visible to anyone who can see the work item, and stays until someone deletes it. The app stores only the comment's ID and reads the person's name from the comment when the panel opens. If the comment is deleted, that check record or override no longer counts.

## Comments the app reads
The app reads a work item's comments to find its own audit comments and comments from app accounts (such as coding agents) that say the work is done, so it can show that claim next to the evidence. It stores nothing from these comments, and comments never count as evidence.

## AI suggestions
When AI suggestions are on, the app uses Forge LLMs (Atlassian-hosted) to suggest evidence for new acceptance criteria. Only the work item summary, the acceptance criteria text and the names of this site's link types are sent. AI suggestions never decide a verdict. A Jira admin can turn them off on the app's setup page.

## Rovo
When someone asks the Verifier agent, or another Rovo agent that uses the "Verify completion" action, about a work item they can see, the app gives Rovo: the verdict and its explanation, the acceptance criteria and which of them have evidence, whether the Done gate would allow the move, for a valid override the name of the person who made it and their reason, and up to 200 characters of a comment from an app account that says the work is done. Rovo uses this to answer that person; the app stores nothing new.

## Logs
The app writes operational logs on the Forge platform, which the developer can read for troubleshooting. They contain work item keys, verdicts, timings, the site ID and error messages. They do not contain names, account IDs, descriptions or comments. For the seeded demo items only, a log entry may include demo criteria text.

## Removing data
After the app is uninstalled, Atlassian deletes its Forge storage on Atlassian's own schedule (Atlassian's documentation currently says data is kept for 14 days after uninstalling). Data the app wrote into Jira (issue and project properties, audit comments and the demo project) stays in your site until you delete it. Before uninstalling, click "Remove gate" on the setup page.

## Changes
If this policy changes, the effective date above will change. Questions: kadaruharshith@gmail.com.
