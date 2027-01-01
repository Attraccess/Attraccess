import { expect, it } from 'vitest';
import { legendOf } from './layerColors';

const t = (key: string) => key;

it('names the kinds of line as people read them, and keeps the number their lines carry', () => {
  const legend = legendOf('feature', [], ['Something new', 'Sparse infill', 'Outer wall'], [], t);
  expect([...legend].sort((a, b) => a.rank - b.rank).map(({ key, name }) => [key, name])).toEqual([
    [2, 'slicer.feature.outerWall'],
    [1, 'slicer.feature.sparseInfill'],
    [0, 'Something new'],
  ]);
});

it('shows filaments in their own colours', () => {
  const filament = { slot: null, type: 'PLA', color: '#ffffff', grams: 1, material: 'PLA Matte' };
  const [first, second] = legendOf('tool', [filament, { ...filament, color: null }], [], [], t);
  expect(first).toMatchObject({ key: 0, color: '#ffffff', rank: 0 });
  expect(second.color).toMatch(/^#[0-9a-f]{6}$/);
});
