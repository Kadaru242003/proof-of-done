# proof-of-done

Proof of Done for Jira: checks that a work item's "Done" is backed by evidence before it closes. AI proposes, rules decide, a human approves. Built on Atlassian Forge for Codegeist 2026.

Status: technical spike in progress (see spike/SPIKE.md). The real app is not built yet.

## Cost controls

The app uses Forge LLMs (Atlassian-hosted) only to suggest evidence requirements in bulk. Verdicts never use the LLM.

Limits built into the app:
- Suggestions are cached by a hash of the criteria text. A call happens only when criteria change.
- Temperature 0 and a capped output length.
- At most 30 LLM calls per site per day, and at most 200 per site per month. Failed calls count too.
- A per-site on/off toggle on the app's admin page.
- A global kill switch: the LLM_ENABLED environment variable. When it is false, every site falls back to the rule-based suggester. Nothing breaks.
- Every LLM call writes one log line: site, input tokens, output tokens, cached or not, and cap state. No work item content is logged.

Global kill switch (run in the app folder; a variable change takes effect after a deploy to the same environment):

    Turn LLM off:  forge variables set --environment production LLM_ENABLED false && forge deploy --environment production
    Turn LLM on:   forge variables set --environment production LLM_ENABLED true && forge deploy --environment production

Default during development: LLM_ENABLED is true only in the development environment, which is installed only on the developer's own site. Production stays false until the app is ready for judging, then gets switched on.

There is no hard spending cap in the Developer Console. Atlassian emails usage alerts at 50, 75, 90 and 100 percent of chargeable thresholds, but you cannot set your own budget or stop billing there. The limits above (30 calls per site per day, 200 per site per month, the per-site toggle, the global kill switch) are the real cap. Worst case: about $0.40 per site per month at current Forge LLMs prices.

Check usage:
- Logs: forge logs --environment production --since 1d (look for "evt":"llm" lines)
- Costs: Developer Console > your Developer Space > Usage and costs
