import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Text, Heading, Lozenge, Button, SectionMessage, Select, Textfield, Spinner, useProductContext,
} from '@forge/react';
import { invoke, rovo, requestJira } from '@forge/bridge';
import { describeRequirement, describeLinkSource } from '../core/describe';

// Dates in the viewer's own time zone.
const day = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return String(iso).slice(0, 10); } };

const VERDICT_LOOK = {
  verified: { appearance: 'success', label: 'Verified' },
  contradicted: { appearance: 'removed', label: 'Contradicted' },
  unverified: { appearance: 'moved', label: 'Unverified' },
  'no-criteria': { appearance: 'default', label: 'No criteria' },
};
const STATUS_LOOK = {
  met: { appearance: 'success', label: 'met' },
  contradicted: { appearance: 'removed', label: 'contradicted' },
  unverified: { appearance: 'moved', label: 'missing' },
  'needs-requirement': { appearance: 'default', label: 'no requirement' },
};
const TYPE_OPTIONS = [
  { label: 'Linked doc (title contains)', value: 'linkedDoc', field: 'titleContains' },
  { label: 'Check recorded as PASS (name)', value: 'checkRecorded', field: 'name' },
  { label: 'No open blocker', value: 'noOpenBlocker', field: null },
  { label: 'Linked item resolved (link type)', value: 'linkedIssueResolved', field: 'linkType' },
  { label: 'Field has a value (field ID)', value: 'fieldSet', field: 'fieldId' },
  { label: 'Attachment (name pattern)', value: 'attachment', field: 'namePattern' },
];

const Editor = ({ initial, onSave, onCancel }) => {
  const [type, setType] = useState(TYPE_OPTIONS.find((o) => o.value === initial?.type) || TYPE_OPTIONS[0]);
  const [param, setParam] = useState(initial && type.field ? initial[type.field] || '' : '');
  return (
    <Stack space="space.075">
      <Select options={TYPE_OPTIONS} value={type} onChange={(o) => { setType(o); setParam(''); }} />
      {type.field && <Textfield placeholder={type.label} defaultValue={param} onChange={(e) => setParam(e?.target?.value ?? e)} />}
      <Inline space="space.100">
        <Button appearance="primary" onClick={() => onSave(type.field ? { type: type.value, [type.field]: param } : { type: type.value })}>Save</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </Inline>
    </Stack>
  );
};

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState(null);
  const [reason, setReason] = useState('');
  const [formKey, setFormKey] = useState(0);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try { setState(await fn()); } catch (e) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };
  // Confluence titles: Jira gives the app a placeholder for pages the app cannot see. The panel reads the
  // links as the person viewing it, and sends titles that person can see so the app can use them.
  const confirmTitles = async (s) => {
    const hidden = (s?.evidence?.remoteLinks || []).filter((l) => l.source === 'confluence' && l.titleSource !== 'link');
    if (!hidden.length) return s;
    try {
      const res = await requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/remotelink`, { headers: { Accept: 'application/json' } });
      if (!res.ok) return s;
      const mine = Object.fromEntries((await res.json()).map((r) => [String(r.id), String(r.object?.title || '').trim()]));
      const titles = {};
      for (const l of hidden) {
        const t = mine[l.id];
        if (t && t !== 'Wiki Page' && t !== l.title) titles[l.id] = t;
      }
      return Object.keys(titles).length ? await invoke('confirmLinkTitles', { issueKey, titles }) : s;
    } catch {
      return s;
    }
  };
  const load = () => run(async () => confirmTitles(await invoke('getState', { issueKey })));
  useEffect(() => { if (issueKey) load(); }, [issueKey]);

  if (error && !state) return <SectionMessage appearance="error">{error}</SectionMessage>;
  if (!state) return <Inline space="space.100"><Spinner size="small" /><Text>Reading evidence...</Text></Inline>;
  const override = () => run(async () => {
    const next = await invoke('recordOverride', { issueKey, reason });
    setReason('');
    setFormKey((k) => k + 1);
    return next;
  });
  const overrideForm = (
    <Stack space="space.075">
      <Heading as="h4">Override</Heading>
      <Text>Moving to Done is blocked while this is not verified. You can override with a written reason. It is posted as a comment that names you, and it stops applying if the evidence changes or that comment is deleted.</Text>
      <Textfield key={formKey} placeholder="Reason (at least 10 characters)" defaultValue="" onChange={(e) => setReason(e?.target?.value ?? e)} />
      <Button isDisabled={busy || reason.trim().length < 10} onClick={() => override()}>Override</Button>
    </Stack>
  );
  if (!state.criteria.length) {
    if (state.criteriaRemoved) {
      return (
        <Stack space="space.200">
          <Lozenge appearance="removed" isBold>Criteria removed</Lozenge>
          <SectionMessage appearance="warning"><Text>Acceptance criteria were removed after evidence was set up. Restore them, or override with a reason. Until then, the Done gate blocks this item.</Text></SectionMessage>
          {error && <SectionMessage appearance="error">{error}</SectionMessage>}
          {state.override?.valid
            ? <SectionMessage appearance="warning"><Text>Overridden by {state.override.byName || 'a person'} on {day(state.override.at)}. Reason: {state.override.reason}</Text></SectionMessage>
            : overrideForm}
          <Button isDisabled={busy} onClick={load}>Re-check</Button>
        </Stack>
      );
    }
    return (
      <Stack space="space.100">
        <Lozenge isBold>No criteria</Lozenge>
        <Text>No acceptance criteria to verify. The Done gate lets this item through.</Text>
        <Text>To have it checked, add an "Acceptance criteria" heading with a numbered or bulleted list to the description, then click Re-check.</Text>
        <Button isDisabled={busy} onClick={load}>Re-check</Button>
      </Stack>
    );
  }

  const pending = state.criteria.filter((c) => !state.accepted[c.id]);
  const resultOf = (id) => state.verdict.results.find((r) => r.id === id);
  const v = VERDICT_LOOK[state.verdict.verdict] || VERDICT_LOOK.unverified;
  const acceptAll = () => {
    const requirements = Object.fromEntries(pending.filter((c) => state.suggestions[c.id]).map((c) => [c.id, state.suggestions[c.id]]));
    // Optimistic: show them as accepted at once, then replace with the saved state.
    setState({ ...state, accepted: { ...state.accepted, ...requirements } });
    run(() => invoke('acceptAll', { issueKey, requirements }));
  };
  const saveEdit = (id, requirement) => { setEditing(null); run(() => invoke('acceptAll', { issueKey, requirements: { [id]: requirement } })); };
  const record = (name, result) => run(() => invoke('recordCheck', { issueKey, name, result }));
  const ask = () => rovo.open({ type: 'forge', agentKey: 'pod-verifier', agentName: 'Verifier', prompt: `Why is ${issueKey} ${state.verdict.verdict}?` })
    .catch(() => setError('Could not open Rovo Chat on this site.'));

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={v.appearance} isBold>{v.label}</Lozenge>
        {busy && <Spinner size="small" />}
      </Inline>
      <Text>{state.verdict.explanation.split('\n')[0]}</Text>
      {error && <SectionMessage appearance="error">{error}</SectionMessage>}

      {pending.length > 0 && (
        <SectionMessage appearance="information">
          <Stack space="space.100">
            <Text>Suggested evidence for {pending.length} {pending.length === 1 ? 'criterion' : 'criteria'}. Review, then accept.</Text>
            <Button appearance="primary" isDisabled={busy} onClick={acceptAll}>Accept all</Button>
          </Stack>
        </SectionMessage>
      )}

      <Heading as="h4">Acceptance criteria</Heading>
      {state.criteria.map((c) => {
        const acc = state.accepted[c.id];
        const sug = state.suggestions[c.id];
        const res = resultOf(c.id);
        const look = STATUS_LOOK[res?.status] || STATUS_LOOK['needs-requirement'];
        return (
          <Stack key={c.id} space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={look.appearance}>{look.label}</Lozenge>
              <Text>{c.text}</Text>
            </Inline>
            {editing === c.id ? (
              <Editor initial={acc || sug} onSave={(r) => saveEdit(c.id, r)} onCancel={() => setEditing(null)} />
            ) : (
              <Inline space="space.100" alignBlock="center">
                <Text>{describeRequirement(acc || sug)}</Text>
                {!acc && sug && <Lozenge>{sug.source === 'ai' ? 'AI suggested' : 'Rule suggested'}</Lozenge>}
                <Button appearance="subtle" onClick={() => setEditing(c.id)}>Edit</Button>
              </Inline>
            )}
            {acc && res?.status !== 'met' && <Text>{res?.reason}</Text>}
            {acc?.type === 'checkRecorded' && (
              <Inline space="space.100">
                <Button appearance="subtle" isDisabled={busy} onClick={() => record(acc.name, 'PASS')}>Record PASS</Button>
                <Button appearance="subtle" isDisabled={busy} onClick={() => record(acc.name, 'FAIL')}>Record FAIL</Button>
              </Inline>
            )}
          </Stack>
        );
      })}

      {state.override?.valid && (
        <SectionMessage appearance="warning">
          <Text>Overridden by {state.override.byName || 'a person'} on {day(state.override.at)} (verdict was {state.override.verdictAtTime}). Reason: {state.override.reason}</Text>
        </SectionMessage>
      )}
      {state.override && !state.override.valid && state.verdict.verdict !== 'verified' && (
        <SectionMessage appearance="information">
          <Text>{state.override.whyInvalid === 'audit-comment-missing'
            ? `An override was recorded on ${day(state.override.at)}, but its audit comment was deleted, so it no longer applies.`
            : `An override was recorded on ${day(state.override.at)}, but the evidence has changed since, so it no longer applies.`}</Text>
        </SectionMessage>
      )}
      {state.verdict.verdict !== 'verified' && !state.override?.valid && (
        overrideForm
      )}

      <Heading as="h4">Evidence found</Heading>
      <Text>Linked docs: {state.evidence.remoteLinks.length ? state.evidence.remoteLinks.map((l) => `${l.title}, ${describeLinkSource(l)}`).join('; ') : 'none'}</Text>
      <Text>Linked items: {state.evidence.issueLinks.length ? state.evidence.issueLinks.map((l) => `${l.relation} ${l.otherKey}`).join('; ') : 'none'}</Text>
      <Text>Checks: {state.evidence.checks.length ? state.evidence.checks.map((c) => {
        const who = c.commentId ? state.checkRecordedBy?.[c.commentId] : null;
        return `${c.name} ${c.result}${c.commentId ? (who ? `, recorded by ${who}` : '') : ', seeded'}`;
      }).join('; ') : 'none'}</Text>
      {state.uncountedChecks > 0 && <Text>{state.uncountedChecks === 1 ? '1 check record does' : `${state.uncountedChecks} check records do`} not count because the audit comment was deleted.</Text>}

      <Inline space="space.100" alignBlock="center">
        <Button isDisabled={busy} onClick={load}>Re-check</Button>
        <Button onClick={ask}>Ask Verifier</Button>
        <Text>Evidence {state.verdict.hash.slice(0, 8)}</Text>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
