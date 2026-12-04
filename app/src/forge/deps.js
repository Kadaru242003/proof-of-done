// Builds the dependency bundle the core needs, from Forge services.
import { chat, list } from '@forge/llm';
import { asAppRequester, verdictStore, settingsStore, llmCache, llmCounter, llmMonthly } from './adapters';
import { planForIssue } from '../core/seed';

// Does this person have this permission on the work item? Asked as the app, about that person, so no per-user consent is needed.
async function hasPermission(accountId, issueKey, permission) {
  const q = `accountId=${encodeURIComponent(accountId)}&issueKey=${encodeURIComponent(issueKey)}&permissions=${encodeURIComponent(permission)}`;
  const res = await asAppRequester(`/rest/api/3/user/permission/search?${q}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return false;
  const users = await res.json();
  return Array.isArray(users) && users.some((u) => u?.accountId === accountId);
}

export function forgeDeps(context = {}) {
  return {
    requester: asAppRequester,
    verdicts: verdictStore,
    planForIssue: (issueKey) => planForIssue(asAppRequester, issueKey),
    // Can this person browse the work item? Asked as the app, about that person, so no per-user consent is needed.
    canBrowse: (accountId, issueKey) => hasPermission(accountId, issueKey, 'BROWSE_PROJECTS'),
    hasPermission,
    displayName: async (accountId) => {
      const res = await asAppRequester(`/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`, { headers: { Accept: 'application/json' } });
      return res.ok ? (await res.json()).displayName || null : null;
    },
    suggestDeps: {
      env: { LLM_ENABLED: process.env.LLM_ENABLED },
      settings: settingsStore,
      cache: llmCache,
      counter: llmCounter,
      monthly: llmMonthly,
      chat,
      list,
      linkTypes: async () => {
        const res = await asAppRequester('/rest/api/3/issueLinkType', { headers: { Accept: 'application/json' } });
        if (!res.ok) return null;
        return ((await res.json()).issueLinkTypes || []).map((t) => t.name).filter(Boolean);
      },
      log: (line) => console.log(JSON.stringify(line)),
      siteId: context.cloudId || null,
      today: new Date().toISOString().slice(0, 10),
    },
  };
}
