// The manifest's converters: each one turns the wire value into the shown one (and a command argument back), and a wire
// value it cannot read gives null (unknown), never 0.
import { AIR_QUALITY_LEVELS, CONCENTRATION_LEVELS } from './environment';
import {
  argumentToDisplay,
  argumentToWire,
  colorArguments,
  CONVERTERS,
  hexToHueSaturation,
  hexToXy,
  type ConverterName,
} from './converters';

type Case = [wire: unknown, shown: unknown];

/** Shown values (or options, or units) by wire value, for every converter of the registry. */
const CASES: Record<ConverterName, readonly Case[]> = {
  hundredths: [
    [2150, 21.5],
    [-1234, -12.34],
    [Number.NaN, null],
  ],
  percent100ths: [
    [0, 0],
    [5000, 50],
    [10_000, 100],
  ],
  batteryHalfPercent: [
    [0, 0],
    [1, 0.5],
    [41, 20.5],
    [200, 100],
  ],
  millivolts: [
    [3000, 3],
    [1234, 1.234],
  ],
  pressureKpa: [
    [1013, 101.3],
    [0, 0],
  ],
  flowCubicMetresPerHour: [
    [125, 12.5],
    [0, 0],
  ],
  miredKelvin: [
    [250, 4000],
    [370, 2703],
    [0, null],
  ],
  illuminanceLux: [
    [1, 1],
    [10_001, 10],
    [40_001, 10_000],
    // Too dark to measure: 0 lx, a measured value. 0xFFFF and beyond are not a measurement.
    [0, 0],
    [0xffff, null],
    [-5, null],
  ],
  nonEmptyList: [
    [[], false],
    [[1], true],
    ['1', null],
  ],
  anyFlag: [
    [0, false],
    [0b100, true],
    [{ currentExceeded: false, leaking: false }, false],
    [{ currentExceeded: false, leaking: true }, true],
    [{ lift: 0, tilt: 2 }, true],
    [[true], null],
    [null, null],
    ['1', null],
    [1.5, null],
  ],
  movement: [
    [0, 'stopped'],
    [{ global: 0, lift: 1, tilt: 0 }, 'moving'],
    ['moving', null],
  ],
  fanModeSequence: [
    [0, [0, 1, 2, 3]],
    [2, [0, 1, 2, 3, 5]],
    [5, [0, 3]],
    [6, null],
    ['2', null],
  ],
  concentrationUnit: [
    [0, 'ppm'],
    [4, 'ug/m3'],
    [7, 'Bq/m3'],
    [8, null],
    [null, null],
  ],
};

/** What a converter makes of one wire value, whatever its kind. */
function shownOf(name: ConverterName, wire: unknown): unknown {
  const converter = CONVERTERS[name];
  switch (converter.kind) {
    case 'numeric':
      return converter.toDisplay(wire as number);
    case 'shape':
      return converter.toDisplay(wire);
    case 'options':
      return converter.options(wire);
    case 'unit':
      return converter.unit(wire);
  }
}

describe('the value converters', () => {
  it('has cases for every converter of the registry', () => {
    expect(Object.keys(CASES).sort()).toEqual(Object.keys(CONVERTERS).sort());
  });

  it.each(
    (Object.entries(CASES) as [ConverterName, readonly Case[]][]).flatMap(([name, cases]) =>
      cases.map(([wire, shown]) => [name, JSON.stringify(wire) ?? String(wire), wire, shown] as const),
    ),
  )('%s reads %s', (name, _label, wire, shown) => {
    expect(shownOf(name, wire)).toEqual(shown);
  });

  it('turns shown argument values back into wire values', () => {
    expect(argumentToWire('percent100ths', 42.5)).toBe(4250);
    expect(argumentToWire('miredKelvin', 4000)).toBe(250);
    expect(argumentToWire('batteryHalfPercent', 20.5)).toBe(41);
    // Without a converter, or with one that only reads, the value passes unchanged.
    expect(argumentToWire(undefined, 7)).toBe(7);
    expect(argumentToWire('illuminanceLux', 7)).toBe(7);
    expect(argumentToWire('anyFlag', 7)).toBe(7);
  });

  it('shows wire argument values', () => {
    expect(argumentToDisplay('miredKelvin', 153)).toBe(6536);
    expect(argumentToDisplay(undefined, 7)).toBe(7);
    expect(argumentToDisplay('anyFlag', 7)).toBe(7);
  });

  it('reads the air quality and concentration levels by wire value', () => {
    expect(AIR_QUALITY_LEVELS).toEqual(['unknown', 'good', 'fair', 'moderate', 'poor', 'veryPoor', 'extremelyPoor']);
    expect(CONCENTRATION_LEVELS[0]).toBe('unknown');
  });
});

describe('the colour conversions', () => {
  it.each([
    ['#ff0000', { hue: 0, saturation: 254 }],
    ['#00ff00', { hue: 85, saturation: 254 }],
    ['#0000ff', { hue: 169, saturation: 254 }],
    ['#ff00ff', { hue: 212, saturation: 254 }],
    ['#ffffff', { hue: 0, saturation: 0 }],
    ['#000000', { hue: 0, saturation: 0 }],
    ['808080', { hue: 0, saturation: 0 }],
  ])('reads %s as hue and saturation', (hex, expected) => {
    expect(hexToHueSaturation(hex)).toEqual(expected);
  });

  it('refuses what is not #rrggbb', () => {
    expect(hexToHueSaturation('red')).toBeNull();
    expect(hexToXy('#fff')).toBeNull();
    expect(colorArguments('hs', '#12345')).toBeNull();
  });

  it('reads a colour as CIE xy, black as the white point', () => {
    expect(hexToXy('#ffffff')).toEqual({ colorX: 20_494, colorY: 21_561 });
    expect(hexToXy('#000000')).toEqual({ colorX: 20_493, colorY: 21_561 });
    expect(colorArguments('xy', '#ff0000')).toEqual(hexToXy('#ff0000'));
    expect(colorArguments('hs', '#ff0000')).toEqual({ hue: 0, saturation: 254 });
  });
});
