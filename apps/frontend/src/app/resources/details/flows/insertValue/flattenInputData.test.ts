import { describe, expect, it } from 'vitest';
import { flattenInputData } from './flattenInputData';

describe('flattenInputData', () => {
  it('lists every single value with its path, in the order of the data', () => {
    const leaves = flattenInputData({
      quantity: 2,
      user: { name: 'Ada', 'full name': 'Ada L.', active: true, note: null },
      items: [{ id: 'a' }, { id: 'b' }],
      empty: {},
    });
    expect(leaves.map(({ path, value }) => [path, value])).toEqual([
      ['quantity', 2],
      ['user.name', 'Ada'],
      ['user.[full name]', 'Ada L.'],
      ['user.active', true],
      ['user.note', null],
      ['items.[0].id', 'a'],
      ['items.[1].id', 'b'],
    ]);
  });

  it('leaves out keys a path cannot hold and stops at its limits', () => {
    expect(flattenInputData({ 'a]b': 1, ok: 2 }).map((leaf) => leaf.path)).toEqual(['ok']);
    expect(flattenInputData({ list: [1, 2, 3] }, { maxArrayItems: 2 }).map((leaf) => leaf.path)).toEqual([
      'list.[0]',
      'list.[1]',
    ]);
    expect(flattenInputData({ a: { b: { c: 1 } }, d: 2 }, { maxDepth: 2 }).map((leaf) => leaf.path)).toEqual(['d']);
    expect(flattenInputData({ a: 1, b: 2, c: 3 }, { maxLeaves: 2 })).toHaveLength(2);
  });

  it('has no paths for data that is no object', () => {
    expect(flattenInputData('text')).toEqual([]);
    expect(flattenInputData(undefined)).toEqual([]);
  });
});
