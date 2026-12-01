import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Stack, Text, Heading, SectionMessage, List, ListItem, Toggle, Label, Inline } from '@forge/react';
import { invoke } from '@forge/bridge';
import { ITEMS } from '../core/seedPlan';

const SUMMARY = Object.fromEntries(ITEMS.map((i) => [i.ref, i.summary]));
const keyNum = (k) => Number(String(k).split('-')[1] || 0);

const App = () => {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const s = await invoke('seedStatus');
    setStatus(s);
    return s;
  };

  const [settings, setSettings] = useState(null);
  const [resetMsg, setResetMsg] = useState(null);
  const [gate, setGate] = useState(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateMsg, setGateMsg] = useState(null);
  const refreshGate = async () => setGate(await invoke('gateStatus'));
  useEffect(() => { refresh(); invoke('getSettings').then(setSettings); refreshGate(); }, []);
  const changeGate = async (action) => {
    setGateBusy(true);
    setGateMsg(null);
    try {
      const r = await invoke(action === 'attach' ? 'attachGate' : 'removeGate');
      const words = {
        attached: 'Gate attached.', 'already-attached': 'Gate was already attached. Nothing changed.',
        removed: 'Gate removed. All demo items can move to Done again.', 'not-attached': 'Gate was not attached. Nothing changed.',
        running: 'Another change is already running. Try again in a moment.',
      };
      let msg = r.status === 'blocked' ? r.reason : r.status === 'failed' ? `Could not change the gate: ${r.error}` : words[r.status] || r.status;
      if (r.safety) msg += r.safety.unchanged ? ` Other projects unchanged: ${r.safety.otherWorkflowsChecked} workflows checked.` : ' Warning: another workflow changed while this ran. Check your workflows.';
      setGateMsg({ ok: !['blocked', 'failed'].includes(r.status) && r.safety?.unchanged !== false, text: msg });
      await refreshGate();
    } finally {
      setGateBusy(false);
    }
  };
  const toggleLlm = async () => {
    const next = !settings.llmEnabled;
    setSettings({ ...settings, llmEnabled: next });
    await invoke('setLlmEnabled', { enabled: next });
  };
  // When a seed finishes, check the gate again: the project it needs now exists.
  useEffect(() => { if (status && !status.running) refreshGate(); }, [status?.running, status?.result?.status]);
  useEffect(() => {
    if (!status?.running && status?.result?.status !== 'running') return undefined;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [status?.running, status?.result?.status]);

  const start = async () => {
    setBusy(true);
    try {
      await invoke('startSeed');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const r = status?.result;
  // Between the click and the worker starting, the stored result says "running" before the lock shows it.
  // A stale "running" (worker crashed, lock expired after 15 minutes) does not lock the button forever.
  const recentRun = r?.status === 'running' && Date.now() - Date.parse(r?.at || 0) < 16 * 60 * 1000;
  const working = Boolean(busy || status?.running || recentRun);
  const done = ['seeded', 'resumed', 'upgraded', 'already-seeded'].includes(r?.status)
    && r?.version === status?.currentVersion && !r?.nameNote;
  return (
    <Stack space="space.200">
      <Heading as="h2">Proof of Done setup</Heading>
      <Text>Creates a demo project with 7 work items, one for each verdict outcome. Safe to click more than once.</Text>
      <Button appearance="primary" isDisabled={busy || working || done} onClick={start}>
        {working ? 'Working...' : done ? 'Demo data ready' : r?.version ? 'Update demo data' : 'Create demo data'}
      </Button>
      {status?.running && <SectionMessage appearance="information">Seeding in the background. This page updates every few seconds.</SectionMessage>}
      {r?.status === 'failed' && <SectionMessage appearance="error">Seed failed: {r.error} Click again to resume where it stopped.</SectionMessage>}
      {r?.status === 'blocked' && <SectionMessage appearance="warning">{r.error}</SectionMessage>}
      {r?.nameNote && <SectionMessage appearance="warning">{r.nameNote} Fix that, then click again.</SectionMessage>}
      {r && r.version && r.version !== status?.currentVersion && !status?.running && <SectionMessage appearance="information">The demo data is from an older version. Click to update it in place. No new items are created.</SectionMessage>}
      {done && (
        <SectionMessage appearance="success">
          <Text>Demo data is in project {r.project}.</Text>
          {r.items && (
            <List type="unordered">
              {Object.entries(r.items).sort((a, b) => keyNum(a[1]) - keyNum(b[1])).map(([ref, key]) => <ListItem key={ref}>{key}: {SUMMARY[ref] || ref}</ListItem>)}
            </List>
          )}
        </SectionMessage>
      )}
      {done && (
        <Stack space="space.100">
          <Text>Reset puts the 7 demo items back to their starting state: status Backlog, the seeded summary, description, links and check records, no accepted requirements and no overrides. Links and edits added during a demo are removed. Comments stay. Only the 7 demo items are changed.</Text>
          <Button isDisabled={busy} onClick={async () => { setBusy(true); setResetMsg(null); try { setResetMsg(await invoke('resetDemo')); } catch (e) { setResetMsg({ status: 'failed', problems: [String(e?.message || e)] }); } finally { setBusy(false); } }}>{busy ? 'Resetting...' : 'Reset demo'}</Button>
          {resetMsg?.status === 'reset' && (
            <SectionMessage appearance="success">
              <Text>All 7 demo items are back to their starting state.</Text>
              {resetMsg.changed?.length > 0 && <List type="unordered">{resetMsg.changed.map((c) => <ListItem key={c}>{c}</ListItem>)}</List>}
            </SectionMessage>
          )}
          {resetMsg && resetMsg.status !== 'reset' && (
            <SectionMessage appearance="warning">
              <Text>Reset is not complete. These need attention:</Text>
              <List type="unordered">{(resetMsg.problems || []).map((p) => <ListItem key={p}>{p}</ListItem>)}</List>
              {resetMsg.changed?.length > 0 && <Text>Done: {resetMsg.changed.join('; ')}</Text>}
            </SectionMessage>
          )}
        </Stack>
      )}
      <Heading as="h3">Done gate</Heading>
      <Text>The gate blocks moving a demo work item to Done unless its verdict is Verified or a person recorded an override with a written reason. It changes only the Proof of Done Demo project's workflow. Remove the gate before uninstalling the app, or demo items cannot move to Done.</Text>
      {gate && (
        <Stack space="space.100">
          <Text>{gate.attached ? `Attached to: ${gate.transitions.join(', ')} in "${gate.workflow}".` : gate.safe ? 'Not attached.' : gate.needsDemo ? 'Not attached yet.' : 'Not available.'}</Text>
          {!gate.safe && gate.reason && <SectionMessage appearance={gate.needsDemo ? 'information' : 'warning'}>{gate.reason}</SectionMessage>}
          <Inline space="space.100">
            <Button appearance="primary" isDisabled={gateBusy || !gate.safe || gate.attached} onClick={() => changeGate('attach')}>{gateBusy ? 'Working...' : 'Attach gate'}</Button>
            <Button isDisabled={gateBusy || !gate.safe || !gate.attached} onClick={() => changeGate('remove')}>Remove gate</Button>
          </Inline>
          {gateMsg && <SectionMessage appearance={gateMsg.ok ? 'success' : 'warning'}>{gateMsg.text}</SectionMessage>}
        </Stack>
      )}
      <Heading as="h3">AI suggestions</Heading>
      <Text>When on, Proof of Done asks Forge LLMs (Atlassian-hosted) to suggest evidence for new criteria. Only the work item summary, the acceptance criteria text and the names of this site's link types are sent. Limits: 30 requests a day and 200 a month on this site. When off, rule-based suggestions are used.</Text>
      {settings && (
        <Inline space="space.100" alignBlock="center">
          <Toggle id="llm-toggle" isChecked={settings.llmEnabled} onChange={toggleLlm} />
          <Label labelFor="llm-toggle">AI suggestions on this site</Label>
        </Inline>
      )}
      {settings && !settings.killSwitchOn && <SectionMessage appearance="information">AI suggestions are switched off for this app by its developer, so rule-based suggestions are used everywhere.</SectionMessage>}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
