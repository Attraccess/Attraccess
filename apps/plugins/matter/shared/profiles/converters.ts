// The value converters the manifest names (ATT-1548). Pure functions, outside the definitions, so the manifest stays
// serializable data. A converter turns a wire value into the value shown (and, for command arguments, back): mireds
// into kelvin, 100ths of a percent into percent, Matter's logarithmic illuminance into lux. A wire value it cannot
// read gives null: the caller shows it as unknown, never as 0.
import type { Unit } from './types';

/** A number on the wire and as shown. */
export interface NumericConverter {
  kind: 'numeric';
  toDisplay(wire: number): number | null;
  /** Commands only: the wire value of a shown one. */
  fromDisplay?(display: number): number;
}

/** A wire value of another shape (a list, a bitmap struct, an enum code) read as one shown value. */
export interface ShapeConverter {
  kind: 'shape';
  toDisplay(wire: unknown): number | boolean | string | null;
}

/** A wire value that names a choice list (a fan's mode sequence) or a unit (a concentration's MeasurementUnit). */
export interface OptionsConverter {
  kind: 'options';
  options(wire: unknown): readonly number[] | null;
}
export interface UnitConverter {
  kind: 'unit';
  unit(wire: unknown): Unit | null;
}

export type Converter = NumericConverter | ShapeConverter | OptionsConverter | UnitConverter;

const integer = (wire: unknown): number | null =>
  typeof wire === 'number' && Number.isSafeInteger(wire) ? wire : null;

const scaled = (divisor: number, digits: number): NumericConverter => ({
  kind: 'numeric',
  toDisplay: (wire) => (Number.isFinite(wire) ? Number((wire / divisor).toFixed(digits)) : null),
  fromDisplay: (display) => Math.round(display * divisor),
});

/** Fan Control FanModeSequenceEnum → the FanModeEnum values it allows (0 off, 1 low, 2 medium, 3 high, 5 auto). */
const FAN_MODE_SEQUENCES: readonly (readonly number[])[] = [
  [0, 1, 2, 3],
  [0, 1, 3],
  [0, 1, 2, 3, 5],
  [0, 1, 3, 5],
  [0, 3, 5],
  [0, 3],
];

/** Concentration Measurement MeasurementUnitEnum, by wire value. */
const CONCENTRATION_UNITS: readonly Unit[] = ['ppm', 'ppb', 'ppt', 'mg/m3', 'ug/m3', 'ng/m3', '1/m3', 'Bq/m3'];

/** A bitmap the sidecar sends as a number or as matter.js's object of flags: any set flag. */
function anyFlag(wire: unknown): boolean | null {
  if (typeof wire === 'number' && Number.isSafeInteger(wire)) return wire !== 0;
  if (wire !== null && typeof wire === 'object' && !Array.isArray(wire)) {
    return Object.values(wire as Record<string, unknown>).some((flag) => flag === true || (flag as number) > 0);
  }
  return null;
}

export const CONVERTERS = {
  /** Hundredths (temperature °C, humidity %RH). */
  hundredths: scaled(100, 2),
  /** 100ths of a percent (window covering positions) as percent. */
  percent100ths: scaled(100, 2),
  /** Power Source BatPercentRemaining: half percents (0..200) as percent. */
  batteryHalfPercent: scaled(2, 1),
  /** Power Source BatVoltage: millivolts as volts. */
  millivolts: scaled(1000, 3),
  /** Pressure Measurement: 0.1 kPa steps. */
  pressureKpa: scaled(10, 1),
  /** Flow Measurement: 0.1 m³/h steps. */
  flowCubicMetresPerHour: scaled(10, 1),
  /** Mireds as kelvin; the same conversion both ways (1 000 000 / x). 0 has no colour temperature. */
  miredKelvin: {
    kind: 'numeric',
    toDisplay: (wire) => (wire > 0 ? Math.round(1_000_000 / wire) : null),
    fromDisplay: (display) => Math.round(1_000_000 / display),
  } satisfies NumericConverter,
  /** Illuminance Measurement: 10 000 × log10(lux) + 1; 0 is too dark to measure (0 lx). */
  illuminanceLux: {
    kind: 'numeric',
    toDisplay: (wire) =>
      wire === 0 ? 0 : wire > 0 && wire <= 0xfffe ? Number((10 ** ((wire - 1) / 10_000)).toFixed(1)) : null,
  } satisfies NumericConverter,
  /** A list attribute (ActiveBatChargeFaults): whether it holds anything. */
  nonEmptyList: {
    kind: 'shape',
    toDisplay: (wire) => (Array.isArray(wire) ? wire.length > 0 : null),
  } satisfies ShapeConverter,
  /** A bitmap (ValveFault, OperationalStatus): whether any flag is set. */
  anyFlag: { kind: 'shape', toDisplay: anyFlag } satisfies ShapeConverter,
  /** Window Covering OperationalStatus: `moving` when any of its 2-bit fields is not 0, else `stopped`. */
  movement: {
    kind: 'shape',
    toDisplay: (wire) => {
      const moving = anyFlag(wire);
      return moving === null ? null : moving ? 'moving' : 'stopped';
    },
  } satisfies ShapeConverter,
  /** Fan Control FanModeSequence: the FanMode values the device allows. */
  fanModeSequence: {
    kind: 'options',
    options: (wire) => {
      const index = integer(wire);
      return index === null ? null : (FAN_MODE_SEQUENCES[index] ?? null);
    },
  } satisfies OptionsConverter,
  /** Concentration Measurement MeasurementUnit: the unit of MeasuredValue. */
  concentrationUnit: {
    kind: 'unit',
    unit: (wire) => {
      const index = integer(wire);
      return index === null ? null : (CONCENTRATION_UNITS[index] ?? null);
    },
  } satisfies UnitConverter,
} as const satisfies Record<string, Converter>;

export type ConverterName = keyof typeof CONVERTERS;

export const converter = (name: ConverterName): Converter => CONVERTERS[name];

/** A shown argument value as the wire value, for an argument with a numeric converter. Others pass unchanged. */
export function argumentToWire(name: ConverterName | undefined, display: number): number {
  if (!name) return display;
  const entry: Converter = CONVERTERS[name];
  return entry.kind === 'numeric' && entry.fromDisplay ? entry.fromDisplay(display) : display;
}

/** A wire argument value as shown, for an argument with a numeric converter. */
export function argumentToDisplay(name: ConverterName | undefined, wire: number): number | null {
  if (!name) return wire;
  const entry: Converter = CONVERTERS[name];
  return entry.kind === 'numeric' ? entry.toDisplay(wire) : wire;
}

// --- colour -------------------------------------------------------------------------------------------------------

/** `#rrggbb` as red, green and blue from 0 to 1, or null when it is not one. */
function rgbOf(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) return null;
  return [match[1], match[2], match[3]].map((part) => Number.parseInt(part, 16) / 255) as [number, number, number];
}

const hexOf = (rgb: readonly number[]) =>
  `#${rgb
    .map((part) =>
      Math.round(Math.min(1, Math.max(0, part)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** A colour as Color Control's hue and saturation (both 0..254), or null for anything that is not `#rrggbb`. */
export function hexToHueSaturation(hex: string): { hue: number; saturation: number } | null {
  const rgb = rgbOf(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
  }
  const degrees = (hue * 60 + 360) % 360;
  const saturation = max === 0 ? 0 : delta / max;
  return { hue: Math.round((degrees / 360) * 254), saturation: Math.round(saturation * 254) };
}

/** Color Control's hue and saturation (0..254) as a full-brightness `#rrggbb`. */
export function hueSaturationToHex(hue: number, saturation: number): string {
  const h = ((hue / 254) * 360) / 60;
  const s = saturation / 254;
  const x = s * (1 - Math.abs((h % 2) - 1));
  const sectors: readonly (readonly number[])[] = [
    [s, x, 0],
    [x, s, 0],
    [0, s, x],
    [0, x, s],
    [x, 0, s],
    [s, 0, x],
  ];
  const [r, g, b] = sectors[Math.floor(h) % 6];
  const m = 1 - s;
  return hexOf([r + m, g + m, b + m]);
}

const linear = (channel: number) => (channel > 0.04045 ? ((channel + 0.055) / 1.055) ** 2.4 : channel / 12.92);
const gamma = (channel: number) => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055);
/** Color Control's CurrentX/CurrentY scale: x = CurrentX / 65536. */
const XY_SCALE = 65_536;
const XY_MAX = 0xfeff;

/** A colour as Color Control's CIE xy (0..65279 each, sRGB, D65), or null for anything that is not `#rrggbb`. */
export function hexToXy(hex: string): { colorX: number; colorY: number } | null {
  const rgb = rgbOf(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map(linear);
  const X = r * 0.4124 + g * 0.3576 + b * 0.1805;
  const Y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const Z = r * 0.0193 + g * 0.1192 + b * 0.9505;
  const sum = X + Y + Z;
  // Black has no chromaticity: use the white point.
  const [x, y] = sum === 0 ? [0.3127, 0.329] : [X / sum, Y / sum];
  const clamp = (value: number) => Math.min(XY_MAX, Math.max(0, Math.round(value * XY_SCALE)));
  return { colorX: clamp(x), colorY: clamp(y) };
}

/** Color Control's CurrentX/CurrentY as a full-brightness `#rrggbb`. */
export function xyToHex(colorX: number, colorY: number): string {
  const x = colorX / XY_SCALE;
  const y = colorY / XY_SCALE;
  if (y <= 0) return '#ffffff';
  const X = x / y;
  const Z = (1 - x - y) / y;
  const rgb = [X * 3.2406 - 1.5372 - Z * 0.4986, -X * 0.9689 + 1.8758 + Z * 0.0415, X * 0.0557 - 0.204 + Z * 1.057].map(
    (channel) => Math.max(0, channel),
  );
  const max = Math.max(...rgb, 1e-9);
  return hexOf(rgb.map((channel) => gamma(channel / max)));
}

/** The wire arguments of a `color` command for a picked colour, or null when the colour is not `#rrggbb`. */
export function colorArguments(space: 'hs' | 'xy', hex: string): Record<string, number> | null {
  return space === 'hs' ? hexToHueSaturation(hex) : hexToXy(hex);
}
