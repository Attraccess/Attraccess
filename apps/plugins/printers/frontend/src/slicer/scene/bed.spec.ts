// The lines on the build plate: every 10 mm, bolder every 50 mm, and only where the plate is.
import { LineSegments, type BufferGeometry, type LineBasicMaterial, type Mesh, type MeshBasicMaterial } from 'three';
import { expect, it, vi } from 'vitest';
import type { BuildVolume } from '../../../../shared/slicer/types';
import { slicerNozzle } from '../../slicer.test-utils';
import { createBed } from './bed';

type Lines = LineSegments<BufferGeometry, LineBasicMaterial>;

const square: BuildVolume = {
  ...slicerNozzle.volume,
  bed: [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ],
  excluded: [],
};
const linesOf = (volume: BuildVolume) =>
  createBed(volume).group.children.filter((item): item is Lines => item instanceof LineSegments);
/** Each line as x, y, x, y. */
const ends = ({ geometry }: Lines) => {
  const { array } = geometry.getAttribute('position');
  return Array.from({ length: array.length / 6 }, (_, at) =>
    [0, 1, 3, 4].map((offset) => Math.round(array[at * 6 + offset] * 100) / 100),
  );
};

it('draws a line every 10 mm and leaves the bold ones to their own', () => {
  const [fine, bold] = linesOf(square).map(ends);
  expect(bold).toEqual([
    [0, 0, 0, 100],
    [50, 0, 50, 100],
    [0, 0, 100, 0],
    [0, 50, 100, 50],
  ]);
  expect(fine).toHaveLength(16);
  expect(fine).toContainEqual([10, 0, 10, 100]);
  expect(fine).not.toContainEqual([50, 0, 50, 100]);
});

it('ends the lines at the edge of a plate that is not a square', () => {
  const diamond: BuildVolume = {
    ...square,
    bed: [
      [50, 0],
      [100, 50],
      [50, 100],
      [0, 50],
    ],
  };
  const [fine] = linesOf(diamond).map(ends);
  expect(fine).toContainEqual([20, 30, 20, 70]);
  expect(fine).toContainEqual([40, 10, 60, 10]);
});

it('changes its colours with the page and gives everything back', () => {
  const bed = createBed({ ...square, excluded: [square.bed] });
  const top = bed.group.children[0] as Mesh<BufferGeometry, MeshBasicMaterial>;
  bed.paint(false);
  const light = top.material.color.getHexString();
  bed.paint(true);
  expect(top.material.color.getHexString()).not.toBe(light);
  const freed = vi.fn();
  top.geometry.addEventListener('dispose', freed);
  bed.dispose();
  expect(freed).toHaveBeenCalled();
});
