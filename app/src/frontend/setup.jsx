import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Stack, Text, Heading, SectionMessage, List, ListItem, Toggle, Label, Inline } from '@forge/react';
import { invoke } from '@forge/bridge';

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
  useEffect(() => { refresh(); invoke('getSettings').then(setSettings); }, []);
  const toggleLlm = async () => {
    const next = !settings.llmEnabled;
    setSettings({ ...settings, llmEnabled: next });
    await invoke('setLlmEnabled', { enabled: next });
  };
  useEffect(() => {
    if (!status?.running) return undefined;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [status?.running]);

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
  const done = ['seeded', 'resumed', 'upgraded', 'already-seeded'].includes(r?.status)
    && r?.version === status?.currentVersion && !r?.nameNote;
  return (
    <Stack space="space.200">
      <Heading as="h2">Proof of Done setup</Heading>
      <Text>Creates a demo project with 7 work items, one for each verdict outcome. Safe to click more than once.</Text>
      <Button appearance="primary" isDisabled={busy || status?.running || done} onClick={start}>
        {status?.running ? 'Working...' : done ? 'Demo data ready' : r?.version ? 'Update demo data' : 'Create demo data'}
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
              {Object.entries(r.items).map(([ref, key]) => <ListItem key={ref}>{key}: {ref}</ListItem>)}
            </List>
          )}
        </SectionMessage>
      )}
      {done && (
        <Stack space="space.100">
          <Text>Reset puts the 7 demo items back to their starting state: no accepted requirements and the original check records. Work items, links and comments are not changed.</Text>
          <Button isDisabled={busy} onClick={async () => { setBusy(true); try { setResetMsg((await invoke('resetDemo')).status === 'reset' ? 'Demo items reset.' : 'Reset did not run.'); } catch (e) { setResetMsg(String(e?.message || e)); } finally { setBusy(false); } }}>Reset demo</Button>
          {resetMsg && <Text>{resetMsg}</Text>}
        </Stack>
      )}
      <Heading as="h3">AI suggestions</Heading>
      <Text>When on, Proof of Done asks Forge LLMs (Atlassian-hosted) to suggest evidence for new criteria. Only the work item summary and the criteria text are sent. Limits: 30 requests a day and 200 a month on this site. When off, rule-based suggestions are used.</Text>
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
