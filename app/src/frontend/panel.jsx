import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Stack, Text, Heading, Lozenge, Inline, Button, SectionMessage, useProductContext } from '@forge/react';
import { invoke } from '@forge/bridge';
import { describeRequirement, describeLinkSource } from '../core/describe';

// Spec 1 panel: read-only. Shows what the app sees. Verdicts and Accept all arrive in Spec 2.
const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);

  const load = async () => {
    if (!issueKey) return;
    setError(null);
    try { setState(await invoke('getState', { issueKey })); } catch (e) { setError(String(e)); }
  };
  useEffect(() => { load(); }, [issueKey]);

  if (error) return <SectionMessage appearance="error">{error}</SectionMessage>;
  if (!state) return <Text>Reading evidence...</Text>;
  if (state.error) return <Text>{state.error}</Text>;
  if (!state.criteria.length) return <Text>No "Acceptance criteria" section found in the description.</Text>;

  const ev = state.evidence;
  return (
    <Stack space="space.150">
      <Heading as="h4">Acceptance criteria</Heading>
      {state.criteria.map((c) => (
        <Stack key={c.id} space="space.050">
          <Text>{c.text}</Text>
          <Inline space="space.100">
            <Lozenge appearance={state.accepted[c.id] ? 'success' : 'default'}>{state.accepted[c.id] ? 'accepted' : 'suggested'}</Lozenge>
            <Text>{describeRequirement(state.accepted[c.id] || state.suggestions[c.id])}</Text>
          </Inline>
        </Stack>
      ))}
      <Heading as="h4">Evidence found</Heading>
      <Text>Linked docs: {ev.remoteLinks.length ? ev.remoteLinks.map((l) => `${l.title} (${describeLinkSource(l)})`).join('; ') : 'none'}</Text>
      <Text>Linked items: {ev.issueLinks.length ? ev.issueLinks.map((l) => `${l.relation} ${l.otherKey} (${l.otherStatusCategory})`).join('; ') : 'none'}</Text>
      <Text>Checks: {ev.checks.length ? ev.checks.map((c) => `${c.name} ${c.result}`).join('; ') : 'none'}</Text>
      <Text>Started: {ev.startedAt || 'not started'}</Text>
      <Inline space="space.100">
        <Text>Evidence hash: {state.hash.slice(0, 12)}</Text>
        <Button onClick={load}>Re-check</Button>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
