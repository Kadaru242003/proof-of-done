import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Stack, Text, Heading, SectionMessage, List, ListItem } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const s = await invoke('seedStatus');
    setStatus(s);
    return s;
  };

  useEffect(() => { refresh(); }, []);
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
  const done = ['seeded', 'resumed', 'already-seeded'].includes(r?.status);
  return (
    <Stack space="space.200">
      <Heading as="h2">Proof of Done setup</Heading>
      <Text>Creates a demo project with 7 work items, one for each verdict outcome. Safe to click more than once.</Text>
      <Button appearance="primary" isDisabled={busy || status?.running || done} onClick={start}>
        {status?.running ? 'Seeding...' : done ? 'Demo data ready' : 'Create demo data'}
      </Button>
      {status?.running && <SectionMessage appearance="information">Seeding in the background. This page updates every few seconds.</SectionMessage>}
      {r?.status === 'failed' && <SectionMessage appearance="error">Seed failed: {r.error}. Click again to resume where it stopped.</SectionMessage>}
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
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
