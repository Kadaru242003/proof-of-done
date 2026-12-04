# Proof of Done for Jira

![ci](https://github.com/Kadaru242003/proof-of-done/actions/workflows/ci.yml/badge.svg)

**Nothing reaches Done without evidence, and every override leaves a written trail.**

Proof of Done checks that work moved to Done in Jira is backed by real evidence, whether a coding agent or a person did the work. AI proposes, rules decide, a person approves. Built on Atlassian Forge for Codegeist 2026.

**For** software teams whose tickets are closed by people and, more and more, by coding agents: engineering managers and leads who need "Done" to mean done, QA who owns the checks, and anyone building Rovo agents that should check before they claim.

## What it does
- Reads a work item's acceptance criteria and proposes the evidence each one needs (Forge LLMs, Atlassian-hosted, with a rule-based fallback). One click accepts them.
- Decides the verdict with fixed rules: Verified, Unverified or Contradicted. Same evidence, same verdict, same words.
- A Done gate on the workflow blocks Done until the item is Verified or a person overrides with a written reason.
- Audit comments name who recorded a check or an override; the app stores no account IDs.
- Shows agents' "done" claims next to the evidence, and gives agents a Verify completion action (also a Rovo Studio tool) to check before they claim.

## Try it
- [Install Proof of Done](https://developer.atlassian.com/console/install/ab854bf0-c8e0-411d-b898-4aa29fecf8c5?signature=AYABeFHdTy%2FWZZS3FaGYjaql1MIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBg589TSu8pn8tyLS12FpWxwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGw2hlADpzq5SlK4YAIBEIA7StYzG%2Bn1xgH7Ue5gP%2BPT21HFBCYqBnkprjR7rw5PFmPndCLAx%2B%2BwK7V0%2FQAaootkvLEL6WpJ0ZCa8OcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEsUXlcm0bKW4%2BIOcnf%2FkhOAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMWKElfOdgw8h4vQuEAgEQgDsp%2BSsiNqwYsukZkrFWiZ3tMzv57SBCrYm8HBQcBkvebEkJKrtWRn0jET4ujElfJNNaUMedg1af5N%2FXBAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAVhmmqf851DcE5LPfp2UjiQAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxwU%2BFwNZLkmZ46g7sCARCAOxAdVUJM71IOHJJWylucj9W4OvKDuQ3AcoE3GSjYoT0FxpOW07qss3KVwhcK7jwC0JtNg7qxpWushXhhAgAAAAAMAAAQAAAAAAAAAAAAAAAAAOGTb2WpaLDF9LLnZsnHCXf%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADK8D1XuLChjfZXWTE4gMZUyUod0tNHkI1e5Y%2FS3qKgnV7jPsHH%2FQ2rev99VlToXVKQPt42IlZu7V8GPDtOGTGdPxGM%3D&product=jira) (Jira Cloud, Jira administrator).
- Then follow the [testing instructions](docs/testing-instructions.md): setup takes about 2 minutes and the short path about 3.
- Privacy: [privacy policy](https://kadaru242003.github.io/proof-of-done/privacy.html). Support: [GitHub Issues](https://github.com/Kadaru242003/proof-of-done/issues).

## How it is built

```mermaid
flowchart LR
  P[Issue panel] -->|Accept all, checks, override| C[Core rules]
  G[Done gate: workflow validator] --> C
  A[Rovo: Verifier agent, Verify completion action and tool] --> C
  T[Jira event trigger] --> C
  C -->|suggest only| L[Forge LLMs, Atlassian-hosted]
  C --> S[(Jira issue properties and Forge storage)]
  C --> J[Audit comments in Jira]
```

Forge app, Runs on Atlassian eligible, no external servers. Jira issue panel and admin page (UI Kit), workflow validator (the Done gate), Rovo agent and actions, rovo:mcp tool, Jira event trigger, queue consumer, Forge LLMs and Forge storage. The core logic in app/src/core is plain JavaScript with the Jira calls injected, tested with Vitest against an in-memory Jira (cd app && npm test). Specs and decisions: docs/spec-1 to spec-4.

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

Production has LLM_ENABLED set to true (since Dec 2, 2026) and keeps it on through judging. The per-site and monthly caps apply either way.

There is no hard spending cap in the Developer Console. Atlassian emails usage alerts at 50, 75, 90 and 100 percent of chargeable thresholds, but you cannot set your own budget or stop billing there. The limits above (30 calls per site per day, 200 per site per month, the per-site toggle, the global kill switch) are the real cap. Worst case: about $0.40 per site per month at current Forge LLMs prices.

Check usage:
- Logs: forge logs --environment production --since 1d (look for "evt":"llm" lines)
- Costs: Developer Console > your Developer Space > Usage and costs
