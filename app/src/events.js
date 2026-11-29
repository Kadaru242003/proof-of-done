// Jira event trigger: recompute stored verdicts with rules when an item or its links change.
import { recomputeForEvent } from './core/recompute';
import { asAppRequester, verdictStore } from './forge/adapters';

export const onJiraEvent = async (event) => {
  // Logged on every event (top-level payload keys only), so a missing recompute can be told apart from a missing event.
  const r = await recomputeForEvent(event, { requester: asAppRequester, verdicts: verdictStore });
  console.log(JSON.stringify({ evt: 'recompute', payloadKeys: Object.keys(event || {}).sort(), ...r }));
  return true;
};
