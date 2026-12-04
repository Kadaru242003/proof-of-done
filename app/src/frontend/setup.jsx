import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Stack, Text, Heading, SectionMessage, List, ListItem, Toggle, Label, Inline, Lozenge, Spinner, Box, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import { ITEMS } from '../core/seedPlan';

const row = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius', padding: 'space.100' });

const SUMMARY = Object.fromEntries(ITEMS.map((i) => [i.ref, i.summary]));
const keyNum = (k) => Number(String(k).split('-')[1] || 0);

const App = () => {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  const [loadError, setLoadError] = useState(null);
  const refresh = async () => {
    try {
      const s = await invoke('seedStatus');
      setStatus(s);
      return s;
    } catch (e) {
      setLoadError(`Could not read the demo data status: ${String(e?.message || e)} Reload the page to try again.`);
      return null;
    }
  };

  const [settings, setSettings] = useState(null);
  const [resetMsg, setResetMsg] = useState(null);
  const [gate, setGate] = useState(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateMsg, setGateMsg] = useState(null);
  const refreshGate = async () => {
    try { setGate(await invoke('gateStatus')); } catch (e) { setGate({ error: String(e?.message || e) }); }
  };
  useEffect(() => { refresh(); invoke('getSettings').then(setSettings).catch(() => setSettings(null)); refreshGate(); }, []);
  const changeGate = async (action, projectKey) => {
    setGateBusy(projectKey);
    setGateMsg(null);
    try {
      const r = await invoke(action === 'attach' ? 'attachGate' : 'removeGate', { projectKey });
      const words = {
        attached: `Gate attached to ${projectKey}.`, 'already-attached': `The gate was already attached to ${projectKey}. Nothing changed.`,
        removed: `Gate removed from ${projectKey}. Its work items can move to Done freely.`, 'not-attached': `The gate was not attached to ${projectKey}. Nothing changed.`,
        running: 'Another change is already running. Try again in a moment.',
      };
      let msg = r.status === 'blocked' ? r.reason : r.status === 'failed' ? `Could not change the gate on ${projectKey}: ${r.error}` : words[r.status] || r.status;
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
  // Jira's project search can lag a few seconds behind a new project. While the demo data is ready but the gate list
  // does not show PODEMO yet, check again every 3 seconds, at most 6 times.
  const [gateRetries, setGateRetries] = useState(0);
  const demoReady = ['seeded', 'resumed', 'upgraded', 'already-seeded'].includes(status?.result?.status);
  useEffect(() => {
    if (!demoReady || !gate || gate.error || gate.demoExists || gateRetries >= 6) return undefined;
    const t = setTimeout(() => { setGateRetries((n) => n + 1); refreshGate(); }, 3000);
    return () => clearTimeout(t);
  }, [demoReady, gate, gateRetries]);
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
      {loadError && <SectionMessage appearance="error">{loadError}</SectionMessage>}
      <Heading as="h3">Demo data</Heading>
      <Text>Creates a demo project with 7 work items, one for each verdict outcome. Safe to click more than once.</Text>
      <Inline><Button appearance="primary" isDisabled={busy || working || done} onClick={start}>
        {working ? 'Working...' : done ? 'Demo data ready' : r?.version ? 'Update demo data' : 'Create demo data'}
      </Button></Inline>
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
          <Inline><Button isDisabled={busy} onClick={async () => { setBusy(true); setResetMsg(null); try { setResetMsg(await invoke('resetDemo')); } catch (e) { setResetMsg({ status: 'failed', problems: [String(e?.message || e)] }); } finally { setBusy(false); } }}>{busy ? 'Resetting...' : 'Reset demo'}</Button></Inline>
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
      <Text>The gate blocks moving a work item to Done unless its verdict is Verified or a person recorded an override with a written reason. It only checks work items that have an acceptance criteria section; other work items move to Done as before. Attaching changes only the chosen project's workflow. Remove the gate from every project before uninstalling the app.</Text>
      {!gate && <Inline space="space.100" alignBlock="center"><Spinner size="small" /><Text>Checking which projects can take the gate...</Text></Inline>}
      {gate?.error && <SectionMessage appearance="warning">Could not read the projects: {gate.error}</SectionMessage>}
      {gate && !gate.error && !gate.demoExists && <SectionMessage appearance="information">Create the demo data first to try the gate on the demo project.</SectionMessage>}
      {gate && !gate.error && (
        <Stack space="space.100">
          {(gate.available || []).map((p) => (
            <Box key={p.key} xcss={row}>
            <Inline space="space.100" alignBlock="center" spread="space-between">
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance={p.attached ? 'success' : 'default'}>{p.attached ? 'Attached' : 'Not attached'}</Lozenge>
                <Text>{p.key}: {p.name}</Text>
              </Inline>
              <Button appearance={p.attached ? 'default' : 'primary'} isDisabled={Boolean(gateBusy)} onClick={() => changeGate(p.attached ? 'remove' : 'attach', p.key)}>
                {gateBusy === p.key ? 'Working...' : p.attached ? 'Remove gate' : 'Attach gate'}
              </Button>
            </Inline>
            </Box>
          ))}
          {(() => {
            const u = gate.unavailable || {};
            const total = (u.shared || 0) + (u.perType || 0) + (u.teamManaged || 0) + (u.other || 0);
            if (!total) return null;
            const parts = [];
            if (u.shared) parts.push(`${u.shared} share their workflow with another project`);
            if (u.perType) parts.push(`${u.perType} use different workflows per work type`);
            if (u.teamManaged) parts.push(`${u.teamManaged} are team-managed`);
            if (u.other) parts.push(`${u.other} have no Done transition or could not be read`);
            return <Text>Not available on {total} other {total === 1 ? 'project' : 'projects'}: {parts.join(', ')}. Setup never changes those workflows.</Text>;
          })()}
          {gate.truncated && <Text>Only the first 100 projects are listed.</Text>}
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
