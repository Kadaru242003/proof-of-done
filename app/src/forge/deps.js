// Builds the dependency bundle the core needs, from Forge services.
import { chat, list } from '@forge/llm';
import { asAppRequester, verdictStore, settingsStore, llmCache, llmCounter, llmMonthly } from './adapters';
import { planForIssue } from '../core/seed';

export function forgeDeps(context = {}) {
  return {
    requester: asAppRequester,
    verdicts: verdictStore,
    planForIssue: (issueKey) => planForIssue(asAppRequester, issueKey),
    suggestDeps: {
      env: { LLM_ENABLED: process.env.LLM_ENABLED },
      settings: settingsStore,
      cache: llmCache,
      counter: llmCounter,
      monthly: llmMonthly,
      chat,
      list,
      log: (line) => console.log(JSON.stringify(line)),
      siteId: context.cloudId || null,
      today: new Date().toISOString().slice(0, 10),
    },
  };
}
