// The settings people may change. The API accepts exactly these keys within these ranges; nothing else of a profile
// (above all no G-code and no script) can be set from outside.

export const OPTION_GROUPS = ['shape', 'supportsBed', 'material', 'speed', 'seam'] as const;
export type OptionGroup = (typeof OPTION_GROUPS)[number];

interface OptionBase {
  key: string;
  group: OptionGroup;
  /** Which profile the value belongs to. */
  target: 'process' | 'filament';
  /** Profile keys that are set, when they differ from `key`. */
  profileKeys?: readonly string[];
}

export type SliceOption = OptionBase &
  (
    | { type: 'number' | 'integer' | 'percent'; min: number; max: number; unit?: 'mm' | 'deg' | 'c' | 'mmps' | '%' }
    | { type: 'enum'; values: readonly string[] }
  );

export const PLATE_TYPES = [
  'Cool Plate',
  'Engineering Plate',
  'High Temp Plate',
  'Textured PEI Plate',
  'Textured Cool Plate',
  'Supertack Plate',
] as const;
export type PlateType = (typeof PLATE_TYPES)[number];

/** The filament profile key of the bed temperature on each plate. */
export const BED_TEMPERATURE_KEYS: Record<PlateType, string> = {
  'Cool Plate': 'cool_plate_temp',
  'Engineering Plate': 'eng_plate_temp',
  'High Temp Plate': 'hot_plate_temp',
  'Textured PEI Plate': 'textured_plate_temp',
  'Textured Cool Plate': 'textured_cool_plate_temp',
  'Supertack Plate': 'supertack_plate_temp',
};

const speed = (key: string): SliceOption => ({
  key,
  group: 'speed',
  target: 'process',
  type: 'number',
  min: 5,
  max: 1000,
  unit: 'mmps',
});

export const SLICE_OPTIONS: readonly SliceOption[] = [
  {
    key: 'layer_height',
    group: 'shape',
    target: 'process',
    type: 'number',
    min: 0.04,
    max: 1.2,
    unit: 'mm',
  },
  { key: 'wall_loops', group: 'shape', target: 'process', type: 'integer', min: 1, max: 20 },
  {
    key: 'sparse_infill_density',
    group: 'shape',
    target: 'process',
    type: 'percent',
    min: 0,
    max: 100,
    unit: '%',
  },
  {
    key: 'sparse_infill_pattern',
    group: 'shape',
    target: 'process',
    type: 'enum',
    values: ['grid', 'gyroid', 'honeycomb', 'cubic', 'line', 'triangles', 'crosshatch', 'lightning', 'concentric'],
  },
  { key: 'top_shell_layers', group: 'shape', target: 'process', type: 'integer', min: 0, max: 50 },
  { key: 'bottom_shell_layers', group: 'shape', target: 'process', type: 'integer', min: 0, max: 50 },
  {
    key: 'support_type',
    group: 'supportsBed',
    target: 'process',
    type: 'enum',
    values: ['tree(auto)', 'normal(auto)'],
  },
  {
    key: 'support_threshold_angle',
    group: 'supportsBed',
    target: 'process',
    type: 'integer',
    min: 0,
    max: 90,
    unit: 'deg',
  },
  {
    key: 'brim_type',
    group: 'supportsBed',
    target: 'process',
    type: 'enum',
    values: ['auto_brim', 'outer_only', 'inner_only', 'outer_and_inner', 'no_brim'],
  },
  { key: 'curr_bed_type', group: 'supportsBed', target: 'process', type: 'enum', values: PLATE_TYPES },
  {
    key: 'nozzle_temperature',
    group: 'material',
    target: 'filament',
    profileKeys: ['nozzle_temperature', 'nozzle_temperature_initial_layer'],
    type: 'integer',
    min: 150,
    max: 350,
    unit: 'c',
  },
  {
    key: 'bed_temperature',
    group: 'material',
    target: 'filament',
    profileKeys: Object.values(BED_TEMPERATURE_KEYS).flatMap((key) => [key, `${key}_initial_layer`]),
    type: 'integer',
    min: 0,
    max: 120,
    unit: 'c',
  },
  { key: 'filament_flow_ratio', group: 'material', target: 'filament', type: 'number', min: 0.8, max: 1.2 },
  { key: 'fan_min_speed', group: 'material', target: 'filament', type: 'integer', min: 0, max: 100, unit: '%' },
  { key: 'fan_max_speed', group: 'material', target: 'filament', type: 'integer', min: 0, max: 100, unit: '%' },
  speed('outer_wall_speed'),
  speed('inner_wall_speed'),
  speed('sparse_infill_speed'),
  speed('travel_speed'),
  speed('initial_layer_speed'),
  {
    key: 'seam_position',
    group: 'seam',
    target: 'process',
    type: 'enum',
    values: ['aligned', 'nearest', 'back', 'random'],
  },
  {
    key: 'ironing_type',
    group: 'seam',
    target: 'process',
    type: 'enum',
    values: ['no ironing', 'top', 'topmost', 'solid'],
  },
  { key: 'fuzzy_skin', group: 'seam', target: 'process', type: 'enum', values: ['none', 'external', 'all'] },
];

export type OptionValues = Record<string, string | number>;

/** Settings every printer keeps of its own; all others are the same on all of them. */
export const isPrinterOption = (key: string): boolean => {
  const option = SLICE_OPTIONS.find((item) => item.key === key);
  return key === 'curr_bed_type' || option?.group === 'material' || option?.group === 'speed';
};

/** Limits a printer and its material add to the general ranges. */
export interface PrinterLimits {
  minLayerHeight: number | null;
  maxLayerHeight: number | null;
  maxSpeed: number | null;
  maxNozzleTemperature: number | null;
  maxBedTemperature: number | null;
  plateTypes: readonly string[];
}

export const NO_LIMITS: PrinterLimits = {
  minLayerHeight: null,
  maxLayerHeight: null,
  maxSpeed: null,
  maxNozzleTemperature: null,
  maxBedTemperature: null,
  plateTypes: PLATE_TYPES,
};

/** The range or choices of one option on this printer. */
export function limitsOf(option: SliceOption, limits: PrinterLimits): SliceOption {
  if (option.type === 'enum') {
    if (option.key !== 'curr_bed_type') return option;
    return { ...option, values: option.values.filter((value) => limits.plateTypes.includes(value)) };
  }
  let { min, max } = option;
  if (option.key === 'layer_height') {
    min = limits.minLayerHeight ?? min;
    max = limits.maxLayerHeight ?? max;
  }
  if (option.group === 'speed') max = Math.min(max, limits.maxSpeed ?? max);
  if (option.key === 'nozzle_temperature') max = Math.min(max, limits.maxNozzleTemperature ?? max);
  if (option.key === 'bed_temperature') max = Math.min(max, limits.maxBedTemperature ?? max);
  return { ...option, min, max };
}

export function isAllowedValue(option: SliceOption, value: unknown): boolean {
  if (option.type === 'enum') return typeof value === 'string' && option.values.includes(value);
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (option.type !== 'number' && !Number.isInteger(value)) return false;
  return value >= option.min - 1e-9 && value <= option.max + 1e-9;
}

/** The first key that is unknown or out of its range on this printer, or null when everything is allowed. */
export function invalidOption(values: Record<string, unknown>, limits: PrinterLimits): string | null {
  for (const [key, value] of Object.entries(values)) {
    const option = SLICE_OPTIONS.find((item) => item.key === key);
    if (!option || !isAllowedValue(limitsOf(option, limits), value)) return key;
  }
  return null;
}

/** The settings that can be used on a printer, and the keys of those that cannot. */
export function applicableOptions(
  values: OptionValues,
  limits: PrinterLimits,
  mayUse = true,
): { applied: OptionValues; ignored: string[] } {
  const applied: OptionValues = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (mayUse && invalidOption({ [key]: value }, limits) === null) applied[key] = value;
    else ignored.push(key);
  }
  return { applied, ignored };
}
