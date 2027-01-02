// What the editor says about a plate: which spools it prints in and what does not fit.
import { expect, it } from 'vitest';
import type { MeshInfo } from '../../../shared/slicer/types';
import { nozzleProfiles, plateObject, slicerContext, slicerNozzle, slicerProject } from '../slicer.test-utils';
import { checkPlate, plateColors } from './plateCheck';

const { filaments } = nozzleProfiles;
const slots = [
  { slot: 0, name: 'Slot 1', type: 'PLA', color: '#ffffff' },
  { slot: 1, name: 'Slot 2', type: 'PLA', color: '#000000' },
  { slot: 2, name: 'Slot 3', type: 'PA-CF', color: '#ff0000' },
];
const painted: MeshInfo = { ...slicerProject.meshes[0], color: '#fafafa', paintColors: ['#101010'] };

it('shows every colour as the spool it prints from', () => {
  const { colors, refused } = plateColors([plateObject], [painted], { ...slicerContext, slots }, filaments);
  expect(colors.get('o1')).toEqual(['#ffffff', '#000000']);
  expect(refused).toBeNull();
});

it('shows everything in the one loaded material without a changer', () => {
  const spool = { slot: 254, name: 'Spool', type: 'PLA', color: '#00ff00' };
  const { colors } = plateColors([plateObject], [painted], { ...slicerContext, spool }, filaments);
  expect(colors.get('o1')).toEqual(['#00ff00', '#00ff00']);
});

it('picks no slot by itself that nobody can slice for, and names one that was chosen', () => {
  const red = { ...painted, color: '#ff0000', paintColors: [] };
  const context = { ...slicerContext, slots };
  expect(plateColors([plateObject], [red], context, filaments).refused).toBeNull();
  expect(plateColors([{ ...plateObject, slot: 2 }], [red], context, filaments).refused?.name).toBe('Slot 3');
  // While the profiles are read nobody knows yet what can be sliced for.
  expect(plateColors([{ ...plateObject, slot: 2 }], [red], context, undefined).refused).toBeNull();
});

it('marks every object that does not fit and names the first', () => {
  const mesh = { positions: Float32Array.from([0, 0, 0, 20, 0, 0, 0, 20, 10]), states: new Uint8Array(1) };
  const objects = [
    plateObject,
    { ...plateObject, id: 'o2', name: 'outside', x: 400 },
    { ...plateObject, id: 'o3', name: 'tall', scale: [1, 1, 30] as [number, number, number] },
    { ...plateObject, id: 'o4', meshId: 'loading' },
  ];
  const check = checkPlate(objects, new Map([['m1', mesh]]), slicerNozzle.volume);
  expect([...check.marked]).toEqual(['o2', 'o3']);
  expect(check.misplaced).toEqual({ issue: 'off_bed', name: 'outside' });
  expect(check.taken).toHaveLength(3);
});
