// What moves where, as a person in front of the printer sees it. On some printers the bed moves instead of the head.
import type { Axis } from '../filament/limits';

export type Direction = 'back' | 'right' | 'front' | 'left' | 'up' | 'down';

type MoveLabel =
  | 'headLeft'
  | 'headRight'
  | 'headBack'
  | 'headFront'
  | 'headUp'
  | 'headDown'
  | 'bedBack'
  | 'bedFront'
  | 'bedUp'
  | 'bedDown'
  | 'apart'
  | 'closer';

export interface AxisMove {
  axis: Axis;
  sign: 1 | -1;
  /** The key of what is said about it. */
  label: MoveLabel;
}

/** The axis along which the bed moves instead of the head; null when unknown. */
type BedAxis = 'y' | 'z' | null;

export function moveTo(direction: Direction, bedAxis: BedAxis): AxisMove {
  switch (direction) {
    case 'left':
      return { axis: 'x', sign: -1, label: 'headLeft' };
    case 'right':
      return { axis: 'x', sign: 1, label: 'headRight' };
    // A bed that comes forward does so with a growing Y.
    case 'back':
      return bedAxis === 'y' ? { axis: 'y', sign: -1, label: 'bedBack' } : { axis: 'y', sign: 1, label: 'headBack' };
    case 'front':
      return bedAxis === 'y' ? { axis: 'y', sign: 1, label: 'bedFront' } : { axis: 'y', sign: -1, label: 'headFront' };
    // Z is the distance between nozzle and bed.
    case 'up':
      if (bedAxis === 'z') return { axis: 'z', sign: -1, label: 'bedUp' };
      return { axis: 'z', sign: 1, label: bedAxis === 'y' ? 'headUp' : 'apart' };
    case 'down':
      if (bedAxis === 'z') return { axis: 'z', sign: 1, label: 'bedDown' };
      return { axis: 'z', sign: -1, label: bedAxis === 'y' ? 'headDown' : 'closer' };
  }
}

const WAYS: Record<Axis, [Direction, Direction]> = { x: ['left', 'right'], y: ['front', 'back'], z: ['down', 'up'] };

/** What moves along an axis, and where to: towards minus and towards plus. */
export function axisLabels(axis: Axis, bedAxis: BedAxis): [MoveLabel, MoveLabel] {
  const [minus, plus] = WAYS[axis].map((way) => moveTo(way, bedAxis)).sort((one, other) => one.sign - other.sign);
  return [minus.label, plus.label];
}

/** The key of what the round pad and the buttons beside it move. */
export const padTitle = (bedAxis: BedAxis) => (bedAxis === 'y' ? 'headAndBed' : 'head');
export const heightTitle = (bedAxis: BedAxis) => (bedAxis === 'z' ? 'bed' : bedAxis === 'y' ? 'head' : 'distance');
