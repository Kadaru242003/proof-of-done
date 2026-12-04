import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack, Inline, Text, Heading, Lozenge, Button, SectionMessage, Select, Textfield, Spinner, useProductContext,
  Box, Icon, ProgressBar, Tooltip, List, ListItem, xcss,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';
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
  met: { appearance: 'success', label: 'met', glyph: 'check-circle', color: 'color.icon.success' },
  contradicted: { appearance: 'removed', label: 'contradicted', glyph: 'cross-circle', color: 'color.icon.danger' },
  unverified: { appearance: 'moved', label: 'missing', glyph: 'warning', color: 'color.icon.warning' },
  'needs-requirement': { appearance: 'default', label: 'no requirement', glyph: 'question-circle', color: 'color.icon.subtle' },
};
const TYPE_OPTIONS = [
  { label: 'Linked doc (title contains)', value: 'linkedDoc', field: 'titleContains' },
  { label: 'Check recorded as PASS (name)', value: 'checkRecorded', field: 'name' },
  { label: 'No open blocker', value: 'noOpenBlocker', field: null },
  { label: 'Linked item resolved (link type)', value: 'linkedIssueResolved', field: 'linkType' },
  { label: 'Field has a value (field ID)', value: 'fieldSet', field: 'fieldId' },
  { label: 'Attachment (name pattern)', value: 'attachment', field: 'namePattern' },
];

const card = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.150',
});
const summaryBox = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderRadius: 'border.radius',
  padding: 'space.150',
});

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

// One line that says what the Done gate would do with this item right now.
const GateLine = ({ allows, overridden }) => (
  <Inline space="space.075" alignBlock="center">
    <Icon glyph={allows ? 'unlock' : 'lock'} label="" color={allows ? 'color.icon.success' : 'color.icon.danger'} size="small" />
    <Text>{allows
      ? (overridden ? 'Done gate: would allow this item (overridden by a person).' : 'Done gate: would allow this item.')
      : 'Done gate: would block this item until it is verified or overridden.'}</Text>
  </Inline>
);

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
  const load = () => run(() => invoke('getState', { issueKey }));
  useEffect(() => { if (issueKey) load(); }, [issueKey]);

  if (error && !state) return <SectionMessage appearance="error">{error}</SectionMessage>;
  if (!state) return <Inline space="space.100" alignBlock="center"><Spinner size="small" /><Text>Reading evidence...</Text></Inline>;
  const override = () => run(async () => {
    const next = await invoke('recordOverride', { issueKey, reason });
    setReason('');
    setFormKey((k) => k + 1);
    return next;
  });
  const overrideForm = (
    <Box xcss={card}>
      <Stack space="space.100">
        <Heading as="h4">Override</Heading>
        <Text>Moving to Done is blocked while this is not verified. You can override with a written reason. It is posted as a comment that names you, and it stops applying if the evidence changes or that comment is deleted.</Text>
        <Textfield key={formKey} placeholder="Reason (at least 10 characters)" defaultValue="" onChange={(e) => setReason(e?.target?.value ?? e)} />
        <Inline>
          <Button isDisabled={busy || reason.trim().length < 10} onClick={() => override()}>Override</Button>
        </Inline>
      </Stack>
    </Box>
  );
  if (!state.criteria.length) {
    if (state.criteriaRemoved) {
      return (
        <Stack space="space.200">
          <Box xcss={summaryBox}>
            <Stack space="space.100">
              <Inline><Lozenge appearance="removed" isBold>Criteria removed</Lozenge></Inline>
              <GateLine allows={Boolean(state.override?.valid)} overridden={Boolean(state.override?.valid)} />
            </Stack>
          </Box>
          <SectionMessage appearance="warning"><Text>Acceptance criteria were removed after evidence was set up. Restore them, or override with a reason. Until then, the Done gate blocks this item.</Text></SectionMessage>
          {error && <SectionMessage appearance="error">{error}</SectionMessage>}
          {state.override?.valid
            ? <SectionMessage appearance="warning"><Text>Overridden by {state.override.byName || 'a person'} on {day(state.override.at)}. Reason: {state.override.reason}</Text></SectionMessage>
            : overrideForm}
          <Inline><Button isDisabled={busy} onClick={load}>Re-check</Button></Inline>
        </Stack>
      );
    }
    return (
      <Stack space="space.150">
        <Box xcss={summaryBox}>
          <Stack space="space.100">
            <Inline><Lozenge isBold>No criteria</Lozenge></Inline>
            <GateLine allows />
          </Stack>
        </Box>
        {state.criteriaHint && (
          <SectionMessage appearance="warning" title="Criteria not found">
            <Text>The description mentions acceptance criteria, but no list was found under a heading that reads exactly "Acceptance criteria". Put the criteria as a numbered or bulleted list under that heading, then click Re-check.</Text>
          </SectionMessage>
        )}
        <Text>No acceptance criteria to verify, so the Done gate lets this item through.</Text>
        <Text>To have it checked, add an "Acceptance criteria" heading with a numbered or bulleted list to the description, then click Re-check.</Text>
        <Inline><Button isDisabled={busy} onClick={load}>Re-check</Button></Inline>
      </Stack>
    );
  }

  const pending = state.criteria.filter((c) => !state.accepted[c.id]);
  const suggested = pending.filter((c) => state.suggestions[c.id]);
  const unsuggested = pending.length - suggested.length;
  const resultOf = (id) => state.verdict.results.find((r) => r.id === id);
  const v = VERDICT_LOOK[state.verdict.verdict] || VERDICT_LOOK.unverified;
  const total = state.criteria.length;
  const metCount = state.criteria.filter((c) => state.accepted[c.id] && resultOf(c.id)?.status === 'met').length;
  const verified = state.verdict.verdict === 'verified';
  const overridden = !verified && Boolean(state.override?.valid);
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
  const checksText = state.evidence.checks.map((c) => {
    const who = c.commentId ? state.checkRecordedBy?.[c.commentId] : null;
    return `${c.name} ${c.result}${c.commentId ? (who ? `, recorded by ${who}` : '') : ', seeded'}`;
  });

  return (
    <Stack space="space.200">
      <Box xcss={summaryBox}>
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" spread="space-between">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={v.appearance} isBold>{v.label}</Lozenge>
              <Text>{metCount} of {total} {total === 1 ? 'criterion' : 'criteria'} met</Text>
            </Inline>
            {busy && <Spinner size="small" />}
          </Inline>
          <ProgressBar value={total ? metCount / total : 0} appearance={verified ? 'success' : 'default'} ariaLabel={`${metCount} of ${total} criteria met`} />
          {state.verdict.verdict === 'contradicted' && <Text>{state.verdict.explanation.split('\n')[0]}</Text>}
          <GateLine allows={verified || overridden} overridden={overridden} />
        </Stack>
      </Box>

      {state.agentClaim && (
        <SectionMessage appearance={state.agentClaim.backed ? 'success' : 'warning'} title="Agent claim">
          <Text>{state.agentClaim.line}</Text>
          <Text>An app account commented on {day(state.agentClaim.at)}: "{state.agentClaim.text}"</Text>
          <Text>Comments are never evidence. The verdict comes from the evidence below.</Text>
        </SectionMessage>
      )}
      {error && <SectionMessage appearance="error">{error}</SectionMessage>}

      {suggested.length > 0 && (
        <SectionMessage appearance="information" title="Review suggested evidence">
          <Stack space="space.100">
            <Text>Proof of Done suggested evidence for {suggested.length} {suggested.length === 1 ? 'criterion' : 'criteria'}. Check each one below, edit any that are wrong, then accept.</Text>
            <Inline><Button appearance="primary" isDisabled={busy} onClick={acceptAll}>Accept all</Button></Inline>
          </Stack>
        </SectionMessage>
      )}
      {unsuggested > 0 && (
        <SectionMessage appearance="information">
          <Text>No suggestion for {unsuggested} {unsuggested === 1 ? 'criterion' : 'criteria'}. Click Edit on {unsuggested === 1 ? 'it' : 'each one'} to choose the evidence.</Text>
        </SectionMessage>
      )}

      <Heading as="h4">Acceptance criteria</Heading>
      <Stack space="space.100">
        {state.criteria.map((c) => {
          const acc = state.accepted[c.id];
          const sug = state.suggestions[c.id];
          const res = resultOf(c.id);
          const look = !acc && sug ? { ...STATUS_LOOK['needs-requirement'], label: 'to review' } : (STATUS_LOOK[res?.status] || STATUS_LOOK['needs-requirement']);
          return (
            <Box key={c.id} xcss={card}>
              <Stack space="space.075">
                <Inline space="space.100" alignBlock="start">
                  <Icon glyph={look.glyph} label={look.label} color={look.color} size="small" />
                  <Stack space="space.050">
                    <Text weight="medium">{c.text}</Text>
                    <Inline><Lozenge appearance={look.appearance}>{look.label}</Lozenge></Inline>
                  </Stack>
                </Inline>
                {editing === c.id ? (
                  <Editor initial={acc || sug} onSave={(r) => saveEdit(c.id, r)} onCancel={() => setEditing(null)} />
                ) : (
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Text color="color.text.subtle">Evidence: {describeRequirement(acc || sug)}</Text>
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
            </Box>
          );
        })}
      </Stack>

      {state.override?.valid && (
        <SectionMessage appearance="warning" title="Overridden">
          <Text>Overridden by {state.override.byName || 'a person'} on {day(state.override.at)} (verdict was {state.override.verdictAtTime}). Reason: {state.override.reason}</Text>
        </SectionMessage>
      )}
      {state.override && !state.override.valid && !verified && (
        <SectionMessage appearance="information">
          <Text>{state.override.whyInvalid === 'audit-comment-missing'
            ? `An override was recorded on ${day(state.override.at)}, but its audit comment was deleted, so it no longer applies.`
            : `An override was recorded on ${day(state.override.at)}, but the evidence has changed since, so it no longer applies.`}</Text>
        </SectionMessage>
      )}
      {!verified && !state.override?.valid && overrideForm}

      <Heading as="h4">Evidence found</Heading>
      <List type="unordered">
        <ListItem>Linked docs: {state.evidence.remoteLinks.length ? state.evidence.remoteLinks.map((l) => `${l.title}, ${describeLinkSource(l)}`).join('; ') : 'none'}</ListItem>
        <ListItem>Linked items: {state.evidence.issueLinks.length ? state.evidence.issueLinks.map((l) => `${l.relation} ${l.otherKey}`).join('; ') : 'none'}</ListItem>
        <ListItem>Checks: {checksText.length ? checksText.join('; ') : 'none'}</ListItem>
      </List>
      {state.uncountedChecks > 0 && <Text>{state.uncountedChecks === 1 ? '1 check record does' : `${state.uncountedChecks} check records do`} not count because the audit comment was deleted.</Text>}

      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Button isDisabled={busy} onClick={load}>Re-check</Button>
        <Button iconBefore="ai-agent" onClick={ask}>Ask Verifier</Button>
        <Tooltip content="A fingerprint of the evidence above. An override stops applying when it changes.">
          <Text color="color.text.subtlest">Evidence {state.verdict.hash.slice(0, 8)}</Text>
        </Tooltip>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
