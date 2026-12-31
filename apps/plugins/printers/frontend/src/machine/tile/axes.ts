// What moves where, as a person in front of the printer sees it. On some printers the bed moves instead of the head.
import type { Axis } from '../../../../shared/filament/limits';
import type { MachineView } from '../../api';

export type Direction = 'back' | 'right' | 'front' | 'left' | 'up' | 'down';

export interface AxisMove {
  axis: Axis;
  sign: 1 | -1;
  /** Under `machine`: what is said about it. */
  label: string;
}

type BedAxis = MachineView['bedAxis'];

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

/** Under `machine`: what the round pad and the buttons beside it move. */
export const padTitle = (bedAxis: BedAxis): string => (bedAxis === 'y' ? 'headAndBed' : 'head');
export const heightTitle = (bedAxis: BedAxis): string =>
  bedAxis === 'z' ? 'bed' : bedAxis === 'y' ? 'head' : 'distance';
