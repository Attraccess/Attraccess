// What may be asked of a printer by hand. The server refuses everything else; the pages and the reader offer only this.

export const AXES = ['x', 'y', 'z'] as const;
export type Axis = (typeof AXES)[number];

/** Millimetres for one press. */
export const MOVE_STEPS = [1, 10, 50] as const;
/** The bed and the nozzle can meet along Z. */
export const MAX_Z_STEP = 10;
export const stepsOf = (axis: Axis): number[] => MOVE_STEPS.filter((step) => axis !== 'z' || step <= MAX_Z_STEP);

export const EXTRUDE_LENGTHS = [5, 10, 50] as const;
/** Colder filament grinds instead of moving. */
export const MIN_EXTRUDE_CELSIUS = 170;

export const HEATERS = ['nozzle', 'bed'] as const;
export type Heater = (typeof HEATERS)[number];

export const HEAT_LIMITS: Record<Heater, { min: number; max: number }> = {
  nozzle: { min: 150, max: 300 },
  bed: { min: 30, max: 110 },
};

/** The range for this printer: it may report a lower maximum. */
export function heatRange(heater: Heater, reported: number | null | undefined): { min: number; max: number } {
  const { min, max } = HEAT_LIMITS[heater];
  return { min, max: reported && reported > 0 ? Math.min(max, Math.floor(reported)) : max };
}

/** `0` switches the heater off. */
export function mayHeat(heater: Heater, celsius: number, reported: number | null | undefined): boolean {
  const { min, max } = heatRange(heater, reported);
  return Number.isInteger(celsius) && (celsius === 0 || (celsius >= min && celsius <= max));
}

/** °C for one press. */
export const HEAT_STEP = 5;

/** One step from a target: below the lowest temperature a heater is off, so a step leaps over what would be refused. */
export function steppedHeat({ min, max }: { min: number; max: number }, from: number, by: number): number {
  const next = from + by;
  if (next >= min) return Math.min(next, max);
  return by > 0 ? min : 0;
}

export const HEAT_PRESETS = [
  { name: 'PLA', nozzle: 220, bed: 60 },
  { name: 'PETG', nozzle: 245, bed: 75 },
  { name: 'ABS', nozzle: 250, bed: 90 },
] as const;
/** What follows after the presets. */
export const HEAT_OFF = { name: null, nozzle: 0, bed: 0 } as const;

export const DRY_CELSIUS = { min: 45, max: 65, default: 55 } as const;
export const DRY_HOURS = { min: 1, max: 24, default: 8 } as const;
/** The highest an AMS HT dries at. */
export const DRY_CELSIUS_HT = 85;

const within = (value: number, min: number, max: number): number => Math.min(Math.max(Math.round(value), min), max);

/** How to dry what is in a changer: what was chosen, else what one of its spools asks for, else the usual. */
export function dryingFor(
  changer: { id: number; drying: { maxTemperature: number } | null },
  materials: readonly { changer?: number | null; drying?: { temperature: number; hours: number } | null }[],
  chosen: { celsius?: number; hours?: number } = {},
): { celsius: number; hours: number; max: number } {
  const wanted = materials.find((slot) => slot.changer === changer.id && slot.drying)?.drying;
  const max = changer.drying?.maxTemperature ?? DRY_CELSIUS.max;
  return {
    celsius: within(chosen.celsius ?? wanted?.temperature ?? DRY_CELSIUS.default, DRY_CELSIUS.min, max),
    hours: within(chosen.hours ?? wanted?.hours ?? DRY_HOURS.default, DRY_HOURS.min, DRY_HOURS.max),
    max,
  };
}
