// Parses acceptance criteria from a Jira description (ADF).
// Rule: find a heading or paragraph that reads "Acceptance criteria" (optional colon),
// then take each following list item, or each following numbered/bulleted paragraph,
// as one criterion. Stop at the next heading, or at the first ordinary paragraph after
// criteria have started.
import { sha256 } from './canonical';

const HEADER = /^\s*acceptance\s+criteria\s*:?\s*$/i;
const MARKER = /^\s*(?:\d+[.)]|[-*•]|\[\s?[xX]?\s?\])\s+/;
const CHECKBOX = /^\s*\[\s?[xX]?\s?\]\s+/;

function textOf(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return ' ';
  return (node.content || []).map(textOf).join('');
}

// Flattens ADF into ordered blocks: heading, para, item.
export function blocksOf(adf) {
  const out = [];
  const walk = (node) => {
    if (!node) return;
    switch (node.type) {
      case 'heading':
        out.push({ kind: 'heading', text: textOf(node) });
        return;
      case 'paragraph':
        out.push({ kind: 'para', text: textOf(node) });
        return;
      case 'listItem':
      case 'taskItem': {
        const own = (node.content || []).filter((c) => c.type !== 'bulletList' && c.type !== 'orderedList' && c.type !== 'taskList');
        out.push({ kind: 'item', text: node.type === 'taskItem' ? textOf(node).trim() : own.map(textOf).join(' ') });
        (node.content || []).filter((c) => !own.includes(c)).forEach(walk);
        return;
      }
      default:
        (node.content || []).forEach(walk);
    }
  };
  walk(adf);
  return out;
}

export function normalize(text) {
  return String(text || '')
    .replace(MARKER, '')
    .replace(CHECKBOX, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.;]+$/, '')
    .trim();
}

export function criterionId(text, occurrence = 1) {
  const base = normalize(text).toLowerCase();
  return sha256(occurrence > 1 ? `${base}#${occurrence}` : base).slice(0, 16);
}

export function parseCriteria(adf) {
  const blocks = blocksOf(adf);
  const start = blocks.findIndex((b) => b.kind !== 'item' && HEADER.test(b.text));
  if (start === -1) return [];
  const found = [];
  for (const b of blocks.slice(start + 1)) {
    if (b.kind === 'heading') break;
    if (b.kind === 'item') { found.push(b.text); continue; }
    if (MARKER.test(b.text)) { found.push(b.text); continue; }
    if (b.text.trim() === '') continue;
    if (found.length) break; // ordinary paragraph after criteria: section is over
  }
  const seen = new Map();
  return found
    .map(normalize)
    .filter((t) => t.length > 0)
    .map((text) => {
      const key = text.toLowerCase();
      const n = (seen.get(key) || 0) + 1;
      seen.set(key, n);
      return { id: criterionId(text, n), text };
    });
}
