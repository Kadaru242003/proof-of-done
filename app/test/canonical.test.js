import { describe, it, expect } from 'vitest';
import { canonical, hashOf, sortBy } from '../src/core/canonical';

describe('canonical hashing', () => {
  it('ignores key order', () => {
    expect(hashOf({ a: 1, b: { c: 2, d: [1, 2] } })).toBe(hashOf({ b: { d: [1, 2], c: 2 }, a: 1 }));
  });
  it('changes when any value changes', () => {
    expect(hashOf({ a: 1 })).not.toBe(hashOf({ a: 2 }));
    expect(hashOf({ list: [1, 2] })).not.toBe(hashOf({ list: [2, 1] }));
  });
  it('treats undefined keys as absent', () => {
    expect(canonical({ a: 1, b: undefined })).toBe(canonical({ a: 1 }));
  });
  it('is stable for evidence collected in any order once sorted', () => {
    const x = [{ id: '2', t: 'b' }, { id: '1', t: 'a' }];
    const y = [{ id: '1', t: 'a' }, { id: '2', t: 'b' }];
    expect(hashOf(sortBy(x, 'id'))).toBe(hashOf(sortBy(y, 'id')));
  });
  it('is repeatable across runs', () => {
    const snap = { rulesVersion: 'r1', criteria: [{ id: 'abc', text: 'Docs' }] };
    expect(hashOf(snap)).toBe(hashOf(JSON.parse(JSON.stringify(snap))));
  });
});
