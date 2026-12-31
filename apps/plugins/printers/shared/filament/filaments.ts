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

export const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
