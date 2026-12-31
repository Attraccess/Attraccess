// The materials and colours a person can choose for a slot. Only these names ever reach a printer, so a name can never
// carry a command.

export interface Filament {
  /** As shown and as told to the printer. */
  name: string;
  /** Bambu Lab's generic profile of it. */
  bambuId: string;
  /** The range the material is printed in, in °C. */
  minNozzle: number;
  maxNozzle: number;
}

const filament = (name: string, bambuId: string, minNozzle: number, maxNozzle: number): Filament => ({
  name,
  bambuId,
  minNozzle,
  maxNozzle,
});

/** The common ones first: a reader shows them page by page. */
export const FILAMENTS: readonly Filament[] = [
  filament('PLA', 'GFL99', 190, 240),
  filament('PETG', 'GFG99', 220, 270),
  filament('ABS', 'GFB99', 240, 280),
  filament('ASA', 'GFB98', 240, 280),
  filament('TPU', 'GFU99', 200, 250),
  filament('PC', 'GFC99', 260, 290),
  filament('PA', 'GFN99', 240, 280),
  filament('PLA-CF', 'GFL98', 190, 240),
  filament('PETG-CF', 'GFG98', 240, 270),
  filament('PA-CF', 'GFN98', 260, 300),
  filament('PVA', 'GFS99', 190, 240),
  filament('HIPS', 'GFS98', 220, 270),
  filament('PP', 'GFP97', 220, 250),
  filament('PCTG', 'GFG97', 240, 270),
  filament('BVOH', 'GFS97', 190, 240),
  filament('TPU-AMS', 'GFU98', 200, 250),
  filament('PPA-CF', 'GFN97', 280, 320),
  filament('PPS-CF', 'GFT98', 310, 340),
];

export const filamentOf = (name: string): Filament | null => FILAMENTS.find((item) => item.name === name) ?? null;

/** `key` names the translation. */
export const COMMON_COLORS = [
  { key: 'white', color: '#ffffff' },
  { key: 'black', color: '#000000' },
  { key: 'grey', color: '#8e9089' },
  { key: 'silver', color: '#c0c0c0' },
  { key: 'red', color: '#c12e1f' },
  { key: 'orange', color: '#ff6a13' },
  { key: 'yellow', color: '#f4ee2a' },
  { key: 'green', color: '#00ae42' },
  { key: 'blue', color: '#0a2989' },
  { key: 'lightblue', color: '#56b7e6' },
  { key: 'purple', color: '#5e43b7' },
  { key: 'pink', color: '#f55a74' },
  { key: 'brown', color: '#9d432c' },
] as const;

export type CommonColor = (typeof COMMON_COLORS)[number]['key'];

/** What is called blue is not only the dark one people can choose. */
const NAMED_COLORS: readonly { key: CommonColor; color: string }[] = [
  ...COMMON_COLORS,
  { key: 'blue', color: '#1f6fd0' },
];

/** Lightness and the two colour axes of OKLab, where colours that look alike lie close together. */
function perceived(color: string): number[] {
  const [r, g, b] = [1, 3, 5]
    .map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const isGrey = ([, a, b]: number[]): boolean => Math.hypot(a, b) < 0.04;

/** A dark and a bright red are both red: lightness counts for less than the hue. */
const LIGHTNESS_WEIGHT = 0.3;

const apart = (one: number[], other: number[]): number =>
  Math.hypot((one[0] - other[0]) * LIGHTNESS_WEIGHT, one[1] - other[1], one[2] - other[2]);

/** The common colour that comes closest, to say a colour in words; null for anything but `#rrggbb`. */
export function nearestColor(color: string | null): CommonColor | null {
  // Sliced files write them in capitals.
  if (!color || !COLOR_PATTERN.test(color.toLowerCase())) return null;
  const wanted = perceived(color);
  // A pale blue is nearer to silver than to blue, but nobody calls it silver.
  const candidates = NAMED_COLORS.map(({ key, color: common }) => ({ key, at: perceived(common) })).filter(
    ({ at }) => isGrey(at) === isGrey(wanted),
  );
  return candidates.reduce((best, item) => (apart(item.at, wanted) < apart(best.at, wanted) ? item : best)).key;
}

export const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
