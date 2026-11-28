import { describe, it, expect } from 'vitest';
import { parseCriteria, normalize } from '../src/core/criteria';

const t = (text) => ({ type: 'text', text });
const p = (text) => ({ type: 'paragraph', content: text ? [t(text)] : [] });
const h = (text, level = 3) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const li = (text) => ({ type: 'listItem', content: [p(text)] });
const ol = (...items) => ({ type: 'orderedList', content: items.map(li) });
const ul = (...items) => ({ type: 'bulletList', content: items.map(li) });
const doc = (...content) => ({ type: 'doc', version: 1, content });

describe('parseCriteria', () => {
  it('reads numbered paragraphs (the spike seed format)', () => {
    const c = parseCriteria(doc(p('Acceptance criteria:'), p('1. Docs updated'), p('2. Load test passes'), p('3. No open blocker bugs')));
    expect(c.map((x) => x.text)).toEqual(['Docs updated', 'Load test passes', 'No open blocker bugs']);
  });

  it('reads a bullet list under a heading', () => {
    const c = parseCriteria(doc(h('Acceptance Criteria'), ul('Export returns CSV', 'Docs updated.')));
    expect(c.map((x) => x.text)).toEqual(['Export returns CSV', 'Docs updated']);
  });

  it('reads an ordered list after a paragraph header', () => {
    const c = parseCriteria(doc(p('Some context first.'), p('Acceptance criteria'), ol('A', 'B')));
    expect(c.map((x) => x.text)).toEqual(['A', 'B']);
  });

  it('reads task list items', () => {
    const task = (text, state) => ({ type: 'taskItem', attrs: { state }, content: [t(text)] });
    const c = parseCriteria(doc(h('Acceptance criteria'), { type: 'taskList', content: [task('Feature flag removed', 'TODO'), task('Metrics dashboard', 'DONE')] }));
    expect(c.map((x) => x.text)).toEqual(['Feature flag removed', 'Metrics dashboard']);
  });

  it('returns nothing when there is no criteria section', () => {
    expect(parseCriteria(doc(p('Just a description.'), ul('not criteria')))).toEqual([]);
    expect(parseCriteria(null)).toEqual([]);
  });

  it('skips blank lines inside the section', () => {
    const c = parseCriteria(doc(p('Acceptance criteria:'), p(''), p('1. A'), p(''), p('2. B')));
    expect(c.map((x) => x.text)).toEqual(['A', 'B']);
  });

  it('stops at the next heading or ordinary paragraph', () => {
    const c1 = parseCriteria(doc(h('Acceptance criteria'), ul('A'), h('Notes'), ul('not a criterion')));
    const c2 = parseCriteria(doc(p('Acceptance criteria:'), p('1. A'), p('Out of scope for now.'), p('2. not a criterion')));
    expect(c1.map((x) => x.text)).toEqual(['A']);
    expect(c2.map((x) => x.text)).toEqual(['A']);
  });

  it('keeps IDs stable when criteria are reordered or reformatted', () => {
    const a = parseCriteria(doc(p('Acceptance criteria:'), p('1. Docs updated'), p('2. Load test passes')));
    const b = parseCriteria(doc(h('Acceptance criteria'), ul('load test   passes.', 'Docs updated')));
    expect(new Set(a.map((x) => x.id))).toEqual(new Set(b.map((x) => x.id)));
  });

  it('gives duplicate criteria distinct IDs', () => {
    const c = parseCriteria(doc(p('Acceptance criteria:'), p('- Tested'), p('- Tested')));
    expect(c).toHaveLength(2);
    expect(c[0].id).not.toEqual(c[1].id);
  });
});

describe('normalize', () => {
  it('strips markers, extra spaces and trailing punctuation', () => {
    expect(normalize('  3)   Load   test passes. ')).toBe('Load test passes');
    expect(normalize('- [x] Done item;')).toBe('Done item');
  });
});
