import React, { useState } from 'react';
import ForgeReconciler, { Button, Stack, Text, Textfield, Code } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [projectKey, setProjectKey] = useState('POD');
  const [spaceKey, setSpaceKey] = useState('MD');
  const [out, setOut] = useState('');
  const run = async (name, payload) => {
    setOut(`Running ${name}...`);
    const started = Date.now();
    try {
      const r = await invoke(name, payload);
      setOut(JSON.stringify({ ms: Date.now() - started, ...r }, null, 2));
    } catch (e) { setOut(String(e)); }
  };
  return (
    <Stack space="space.150">
      <Text>Spike checks. C3 creates a company-managed project. C6 seeds one scenario into the project key below.</Text>
      <Textfield label="Project key" value={projectKey} onChange={(e) => setProjectKey(e.target.value)} />
      <Textfield label="Confluence space key" value={spaceKey} onChange={(e) => setSpaceKey(e.target.value)} />
      <Button onClick={() => run('createProject', { key: projectKey })}>C3: Create demo project</Button>
      <Button onClick={() => run('seed', { projectKey, spaceKey })}>C6: Seed one scenario</Button>
      {out && <Code>{out}</Code>}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
