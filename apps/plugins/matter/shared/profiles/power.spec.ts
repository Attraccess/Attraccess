// A battery's type and quantity as one text ("4 × AA"), and the lowest-first order of batteries that report a
// percentage, only a charge level, or neither.
import { ATTRIBUTE } from './clusters';
import { batteryTypeText, compareCharge, chargeSortKey, type BatteryCharge, type BatteryTypeValue } from './power';

const reading =
  (values: Partial<Record<BatteryTypeValue, unknown>>) =>
  (key: BatteryTypeValue): unknown =>
    values[key];

describe('batteryTypeText', () => {
  it('reads the Power Source designation attributes by their specification IDs', () => {
    expect(ATTRIBUTE.powerSource).toMatchObject({
      batReplacementDescription: 0x13,
      batCommonDesignation: 0x14,
      batAnsiDesignation: 0x15,
      batIecDesignation: 0x16,
      batQuantity: 0x19,
    });
  });

  it.each([
    [{ quantity: 4, commonDesignation: 2 }, '4 × AA'],
    [{ quantity: 1, replacementDescription: ' CR2032 coin cell ', commonDesignation: 2 }, '1 × CR2032 coin cell'],
    [{ quantity: 2, commonDesignation: 29 }, '2 × CR123A'],
    [{ quantity: 2, commonDesignation: 0, ansiDesignation: '1604A' }, '2 × 1604A'],
    [{ commonDesignation: 999, iecDesignation: 'LR6' }, 'LR6'],
    [{ quantity: 0, commonDesignation: 1 }, 'AAA'],
    [{ quantity: 2.5, commonDesignation: 1 }, 'AAA'],
    [{ quantity: 4, replacementDescription: '' }, null],
    [{ quantity: 4, commonDesignation: '2' }, null],
    [{}, null],
  ])('reads %j as %s', (values, expected) => {
    expect(batteryTypeText(reading(values))).toBe(expected);
  });
});

describe('the lowest-first battery order', () => {
  const battery = (percent: number | null, chargeLevel: BatteryCharge['chargeLevel']): BatteryCharge => ({
    percent,
    chargeLevel,
  });

  it('places a battery without a percentage by its charge level and an unknown one last', () => {
    expect(chargeSortKey(battery(42, 'ok'))).toBe(42);
    expect(chargeSortKey(battery(null, 'critical'))).toBe(0);
    expect(chargeSortKey(battery(null, 'warning'))).toBe(10);
    expect(chargeSortKey(battery(null, 'ok'))).toBe(100);
    expect(chargeSortKey(battery(null, null))).toBeNull();

    const sorted = [
      battery(null, null),
      battery(null, 'ok'),
      battery(80, 'ok'),
      battery(null, 'warning'),
      battery(5, 'critical'),
      battery(null, 'critical'),
      battery(0, null),
      battery(100, 'ok'),
    ].sort(compareCharge);
    expect(sorted).toEqual([
      battery(null, 'critical'),
      battery(0, null),
      battery(5, 'critical'),
      battery(null, 'warning'),
      battery(80, 'ok'),
      battery(100, 'ok'),
      battery(null, 'ok'),
      battery(null, null),
    ]);
  });
});
