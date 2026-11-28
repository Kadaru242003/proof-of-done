# Proof of Done: spike (throwaway)

This folder answers spike checks C2, C2b, C3, C5, C6 and C7. It gets deleted after the spike. Only the findings carry forward.

Already answered without code (Nov 28):
- C4 evidence inventory: all software projects are company-managed; dev info is empty; Confluence has 157 pages.
- C1 and C1b: Forge cannot call a Rovo agent from backend code. Path B confirmed. The panel opens the Verifier agent in Rovo Chat with rovo.open.

## Run (on your Mac, in this folder)

    cd ~/proof-of-done/spike
    npm install
    forge register
    forge lint
    forge deploy
    forge install --demo-site
    forge eligibility

For forge register, name the app proof-of-done-spike.
For forge install, pick Jira when asked.

## Checks in the browser

C6 seed:
1. Jira settings (gear) > Apps > Proof of Done setup (spike).
2. Set the project key to MOBL and the space key to MD. Click "C6: Seed one scenario".
3. Pass: the output shows status 200 or 201 for every step, plus a new issue key.

C3 one-click project:
1. On the same page, set the project key to POD. Click "C3: Create demo project".
2. Pass: "create project as app" or "create project as user" returns 201, and the workflow scheme read returns 200.

C5 agent:
1. Open the seeded issue. In the Proof of Done (spike) panel, click "Store BLOCK".
2. Click "Ask Verifier". Pass: Rovo Chat opens with the Verifier agent and reports BLOCK with the same reason text.

C2 gate:
1. Jira settings > Work items > Workflows. Edit the MOBL workflow (or the POD workflow if C3 passed).
2. On the transition into Done, add the validator "Proof of Done gate (spike)". Publish.
3. On the seeded issue (verdict BLOCK), move it to Done. Pass: blocked with the Proof of Done message.
4. Click "Store PASS", then move it to Done again. Pass: allowed.
5. Move it back. Add a comment, then try Done. Pass: blocked as "out of date" (the evidence changed).
6. Click "Store BLOCK", then write an override reason and click "Override with reason", then try Done. Pass: allowed, and the override comment is on the issue.

C2b latency:
    forge logs --since 15m
Pass: every "evt":"gate" line shows ms under 2000.

C7 eligibility:
Pass: forge eligibility says the deployed version is eligible for Runs on Atlassian.

Repeatability check:
Click "Store PASS" twice with no changes in between. Pass: the second click says "Same evidence, same verdict: nothing recomputed."
