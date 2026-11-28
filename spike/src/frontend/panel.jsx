import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Stack, Inline, Text, Lozenge, TextArea, SectionMessage, useProductContext } from '@forge/react';
import { invoke, rovo } from '@forge/bridge';

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const [state, setState] = useState(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState(null);

  const refresh = async () => {
    if (!issueKey) return;
    try { setState(await invoke('getState', { issueKey })); } catch (e) { setMsg(String(e)); }
  };
  useEffect(() => { refresh(); }, [issueKey]);

  const store = async (status) => {
    const r = await invoke('storeVerdict', { issueKey, status, reason: status === 'BLOCK' ? 'Load test recorded FAIL (spike stub).' : null });
    setMsg(r.unchanged ? 'Same evidence, same verdict: nothing recomputed.' : `Stored ${status}.`);
    refresh();
  };
  const doOverride = async () => {
    const r = await invoke('override', { issueKey, reason });
    setMsg(r.error || 'Override recorded on the issue.');
    refresh();
  };
  const ask = async () => {
    try {
      await rovo.open({ type: 'forge', agentKey: 'pod-verifier', agentName: 'Verifier', prompt: `Why is ${issueKey} blocked or allowed?` });
    } catch (e) { setMsg(`rovo.open failed: ${String(e)}`); }
  };

  if (!state) return <Text>Loading Proof of Done...</Text>;
  const s = state.stored;
  return (
    <Stack space="space.150">
      <Inline space="space.100">
        <Text>Verdict:</Text>
        <Lozenge appearance={!s ? 'default' : s.override ? 'moved' : s.status === 'PASS' ? 'success' : 'removed'}>
          {!s ? 'none' : s.override ? 'OVERRIDDEN' : s.status}
        </Lozenge>
        <Lozenge appearance={state.upToDate ? 'success' : 'default'}>{state.upToDate ? 'up to date' : 'out of date'}</Lozenge>
      </Inline>
      <Text>Evidence hash: {state.currentHash.slice(0, 12)}</Text>
      {s?.reason && <Text>Reason: {s.reason}</Text>}
      <Inline space="space.100">
        <Button onClick={() => store('PASS')}>Store PASS</Button>
        <Button onClick={() => store('BLOCK')}>Store BLOCK</Button>
        <Button onClick={refresh}>Re-check</Button>
        <Button appearance="primary" onClick={ask}>Ask Verifier</Button>
      </Inline>
      <TextArea placeholder="Override reason (at least 10 characters)" onChange={(e) => setReason(e?.target?.value ?? e)} />
      <Button onClick={doOverride}>Override with reason</Button>
      {msg && <SectionMessage>{msg}</SectionMessage>}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
