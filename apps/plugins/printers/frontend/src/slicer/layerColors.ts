// The colours and names the layers are drawn and explained with.
import type { SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { filamentName } from './filamentName';
import type { ColorBy } from './scene/trackMaterial';

/**
 * The names OrcaSlicer writes into the G-code, with their keys in the translations and a colour each. People who know
 * another slicer find much of it alike; none is too light or too dark for either theme.
 */
const FEATURES: Record<string, { key: string; color: string }> = {
  'Outer wall': { key: 'outerWall', color: '#f0803c' },
  'Inner wall': { key: 'innerWall', color: '#e9c23f' },
  'Overhang wall': { key: 'overhangWall', color: '#3557d6' },
  'Sparse infill': { key: 'sparseInfill', color: '#b8342f' },
  'Internal solid infill': { key: 'solidInfill', color: '#9654cc' },
  'Top surface': { key: 'topSurface', color: '#e4484f' },
  'Bottom surface': { key: 'bottomSurface', color: '#665cc7' },
  Ironing: { key: 'ironing', color: '#f29c9f' },
  Bridge: { key: 'bridge', color: '#4d80ba' },
  'Internal Bridge': { key: 'internalBridge', color: '#7fb0dd' },
  'Gap infill': { key: 'gapInfill', color: '#a9b2bc' },
  'Floating vertical shell': { key: 'floatingShell', color: '#a1286a' },
  Skirt: { key: 'skirt', color: '#0c8a72' },
  Brim: { key: 'brim', color: '#12a08a' },
  Support: { key: 'support', color: '#3fae49' },
  'Support interface': { key: 'supportInterface', color: '#1f7a33' },
  'Support transition': { key: 'supportTransition', color: '#8fbf26' },
  'Prime tower': { key: 'primeTower', color: '#8fcf9b' },
  Custom: { key: 'custom', color: '#5ec7d6' },
  Multiple: { key: 'multiple', color: '#8c6239' },
};

const UNKNOWN = '#7d8894';

export interface LegendEntry {
  /** The number the lines of this kind carry. */
  key: number;
  name: string;
  color: string;
  /** Its place in the list people read. */
  rank: number;
}

/** What the lines of a slice are told apart by, one entry per filament or kind of line. */
export function legendOf(
  by: ColorBy,
  filaments: SliceStats['filaments'],
  features: string[],
  slots: SlicerContext['slots'],
  t: (key: string) => string,
): LegendEntry[] {
  if (by === 'tool')
    return filaments.map((filament, key) => ({
      key,
      name: filamentName(filament, slots, t) || `${key + 1}`,
      color: filament.color ?? UNKNOWN,
      rank: key,
    }));
  const names = Object.keys(FEATURES);
  return features.map((name, key) => {
    const known = FEATURES[name];
    return {
      key,
      name: known ? t(`slicer.feature.${known.key}`) : name,
      color: known?.color ?? UNKNOWN,
      rank: known ? names.indexOf(name) : names.length,
    };
  });
}
