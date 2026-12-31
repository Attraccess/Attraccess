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

export const HEAT_PRESETS = [
  { name: 'PLA', nozzle: 220, bed: 60 },
  { name: 'PETG', nozzle: 245, bed: 75 },
  { name: 'ABS', nozzle: 250, bed: 90 },
] as const;

export const DRY_CELSIUS = { min: 45, max: 65, default: 55 } as const;
export const DRY_HOURS = { min: 1, max: 24, default: 8 } as const;
/** The highest an AMS HT dries at. */
export const DRY_CELSIUS_HT = 85;
