import { describeLinkSource } from './describe';
// Verdict engine. Pure and deterministic: same evidence and requirements, same verdict and same words.
// Rules (shared with the write-up):
//   met          the requirement's evidence is present
//   contradicted only a FAIL check newer than the latest PASS, or an open item that blocks this one
//   unverified   anything else
// Item: any contradicted -> contradicted; all met -> verified; else unverified. Comments are never evidence.

const EXCLUDED_RESOLUTIONS = new Set(["won't do", "won't fix", 'duplicate', 'cannot reproduce', 'declined']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Fixed format, UTC, no locale: identical text on every site and every server.
export function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown time';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm} UTC`;
}

function linkedDoc(req, ev) {
  const want = String(req.titleContains || '').toLowerCase();
  const hit = ev.remoteLinks.find((l) => want && l.title.toLowerCase().includes(want));
  if (hit) return { status: 'met', reason: `Linked doc "${hit.title}" (${hit.source === 'web' ? `web link, ${hit.domain || 'unknown site'}` : hit.source === 'confluence-web' ? 'Confluence page on this site, linked as a web link, title as entered' : describeLinkSource(hit)}).` };
  const hidden = ev.remoteLinks.filter((l) => l.titleSource === 'hidden').length;
  return {
    status: 'unverified',
    reason: hidden
      ? `No linked doc with "${req.titleContains}" in its title. ${hidden === 1 ? 'A Confluence page is linked, but its title' : `${hidden} Confluence pages are linked, but their titles`} cannot be read by the app. Add the page address with "Add web link", with its title as the link text.`
      : `No linked doc with "${req.titleContains}" in its title.`,
  };
}

function checkRecorded(req, ev) {
  const name = String(req.name || '').toLowerCase();
  const records = ev.checks.filter((c) => c.name.toLowerCase() === name);
  if (!records.length) return { status: 'unverified', reason: `No "${req.name}" check recorded.` };
  const latest = records[records.length - 1]; // checks are already in time order
  if (latest.result === 'PASS') return { status: 'met', reason: `Latest "${req.name}" check is PASS (${when(latest.at)}).` };
  const lastPass = [...records].reverse().find((c) => c.result === 'PASS');
  return {
    status: 'contradicted',
    reason: lastPass
      ? `Latest "${req.name}" check is FAIL (${when(latest.at)}), newer than the PASS (${when(lastPass.at)}).`
      : `Latest "${req.name}" check is FAIL (${when(latest.at)}).`,
  };
}

function noOpenBlocker(_req, ev) {
  // By link direction, not by its display text, so a renamed relation still counts.
  const open = ev.issueLinks.filter((l) => l.type === 'Blocks' && l.direction === 'inward' && l.otherStatusCategory !== 'done');
  return open.length
    ? { status: 'contradicted', reason: `Blocked by ${open.map((l) => l.otherKey).join(', ')}, still open.` }
    : { status: 'met', reason: 'Nothing open is blocking this item.' };
}

function linkedIssueResolved(req, ev) {
  const ofType = ev.issueLinks.filter((l) => l.type === req.linkType);
  const done = ofType.find((l) => l.otherStatusCategory === 'done' && !EXCLUDED_RESOLUTIONS.has(String(l.otherResolution || '').toLowerCase()));
  if (done) return { status: 'met', reason: `Linked item ${done.otherKey} is done${done.otherResolution ? ` (${done.otherResolution})` : ''}.` };
  return { status: 'unverified', reason: ofType.length ? `Linked item ${ofType.map((l) => l.otherKey).join(', ')} is not done.` : `No linked item of type "${req.linkType}".` };
}

function fieldSet(req, ev) {
  return ev.fields[req.fieldId]
    ? { status: 'met', reason: `Field ${req.fieldId} has a value.` }
    : { status: 'unverified', reason: `Field ${req.fieldId} is empty.` };
}

// Simple wildcards, case-insensitive: * is any text, ? is one character. Without wildcards, the name must contain
// the pattern. No backtracking blowup: the time is at most pattern length times name length, so no pattern can hang the gate.
export function nameMatches(pattern, name) {
  const p = String(pattern || '').toLowerCase();
  const s = String(name || '').toLowerCase();
  if (!/[*?]/.test(p)) return p.length > 0 && s.includes(p);
  let i = 0; let j = 0; let star = -1; let mark = 0;
  while (i < s.length) {
    if (j < p.length && (p[j] === '?' || p[j] === s[i])) { i += 1; j += 1; }
    else if (j < p.length && p[j] === '*') { star = j; mark = i; j += 1; }
    else if (star !== -1) { j = star + 1; mark += 1; i = mark; }
    else return false;
  }
  while (j < p.length && p[j] === '*') j += 1;
  return j === p.length;
}

function attachment(req, ev) {
  const hit = ev.attachments.find((a) => nameMatches(req.namePattern, a.filename));
  return hit ? { status: 'met', reason: `Attachment "${hit.filename}".` } : { status: 'unverified', reason: `No attachment matching "${req.namePattern}".` };
}

const RULES = { linkedDoc, checkRecorded, noOpenBlocker, linkedIssueResolved, fieldSet, attachment };

export function evaluateCriterion(requirement, evidence) {
  if (!requirement) return { status: 'needs-requirement', reason: 'No requirement accepted yet.' };
  const rule = RULES[requirement.type];
  if (!rule) return { status: 'unverified', reason: `Unknown requirement type "${requirement.type}".` };
  return rule(requirement, evidence);
}

export function evaluate({ criteria, requirements, evidence }) {
  const results = criteria.map((c) => ({ id: c.id, text: c.text, requirement: requirements[c.id] || null, ...evaluateCriterion(requirements[c.id], evidence) }));
  let verdict = 'unverified';
  if (!criteria.length) verdict = 'no-criteria';
  else if (results.some((r) => r.status === 'contradicted')) verdict = 'contradicted';
  else if (results.every((r) => r.status === 'met')) verdict = 'verified';
  return { verdict, results, explanation: explain(verdict, results) };
}

export function explain(verdict, results) {
  const met = results.filter((r) => r.status === 'met').length;
  const head = {
    verified: `Verified: all ${results.length} criteria have evidence.`,
    contradicted: 'Contradicted: evidence says this is not done.',
    unverified: `Unverified: ${met} of ${results.length} criteria have evidence.`,
    'no-criteria': 'No acceptance criteria found in the description.',
  }[verdict];
  const order = { contradicted: 0, unverified: 1, 'needs-requirement': 2, met: 3 };
  const lines = [...results]
    .sort((a, b) => order[a.status] - order[b.status])
    .map((r) => `${r.text}: ${r.reason}`);
  return [head, ...lines].join('\n');
}
