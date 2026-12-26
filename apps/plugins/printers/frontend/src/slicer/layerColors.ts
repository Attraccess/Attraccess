// The colours and names the layers are drawn and explained with.
import type { SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { filamentName } from './filamentName';

/**
 * Colours of the kinds of lines, when only one material is printed: as many as OrcaSlicer has kinds, none too light or
 * too dark for either theme.
 */
const FEATURE_COLORS = [
  '#e8793a',
  '#3b82c4',
  '#2fa66b',
  '#8e5bd1',
  '#e3b505',
  '#d64550',
  '#22b8cf',
  '#e064b7',
  '#8c6239',
  '#9aa3ad',
  '#8fbf26',
  '#4a5ed1',
  '#f59fb8',
  '#12806f',
  '#8a8a1f',
  '#8cc8f5',
  '#a1286a',
  '#f7b98b',
  '#5f7389',
  '#bda4e8',
];

/** The names OrcaSlicer writes into the G-code, with their keys in the translations. */
const FEATURE_KEYS: Record<string, string> = {
  'Inner wall': 'innerWall',
  'Outer wall': 'outerWall',
  'Overhang wall': 'overhangWall',
  'Sparse infill': 'sparseInfill',
  'Internal solid infill': 'solidInfill',
  'Top surface': 'topSurface',
  'Bottom surface': 'bottomSurface',
  Ironing: 'ironing',
  Bridge: 'bridge',
  'Internal Bridge': 'internalBridge',
  'Gap infill': 'gapInfill',
  'Floating vertical shell': 'floatingShell',
  Skirt: 'skirt',
  Brim: 'brim',
  Support: 'support',
  'Support interface': 'supportInterface',
  'Support transition': 'supportTransition',
  'Prime tower': 'primeTower',
  Custom: 'custom',
  Multiple: 'multiple',
};

/** What is needed to tell the lines of a slice apart. */
export interface LayerLegend {
  /** By spool when several are printed, else by the kind of line. */
  by: 'tool' | 'feature';
  /** One per tool or feature number; repeated when there are more of them. */
  colors: string[];
  entries: { name: string; color: string }[];
}

export function legendOf(
  filaments: SliceStats['filaments'],
  features: string[],
  slots: SlicerContext['slots'],
  t: (key: string) => string,
): LayerLegend {
  if (filaments.length > 1) {
    const colors = filaments.map((filament) => filament.color ?? '#9aa3ad');
    return {
      by: 'tool',
      colors,
      entries: filaments.map((filament, index) => ({
        name: filamentName(filament, slots, t) || `${index + 1}`,
        color: colors[index],
      })),
    };
  }
  return {
    by: 'feature',
    colors: FEATURE_COLORS,
    entries: features.map((name, index) => ({
      name: FEATURE_KEYS[name] ? t(`slicer.feature.${FEATURE_KEYS[name]}`) : name,
      color: FEATURE_COLORS[index % FEATURE_COLORS.length],
    })),
  };
}
