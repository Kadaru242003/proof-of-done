// Verifier action. Stub until Spec 2 stores real verdicts.
export const getVerdictAction = async (payload) => {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  return issueKey ? `No Proof of Done verdict is stored for ${issueKey} yet.` : 'No work item key was given.';
};
