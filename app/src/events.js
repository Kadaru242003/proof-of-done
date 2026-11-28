// Jira event trigger: recompute stored verdicts with rules when an item or its links change.
import { recomputeForEvent } from './core/recompute';
import { asAppRequester, verdictStore } from './forge/adapters';

export const onJiraEvent = async (event) => {
  const r = await recomputeForEvent(event, { requester: asAppRequester, verdicts: verdictStore });
  if (r.recomputed.length) console.log(JSON.stringify({ evt: 'recompute', ...r }));
  return true;
};
