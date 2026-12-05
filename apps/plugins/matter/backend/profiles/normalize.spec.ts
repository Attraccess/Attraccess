import { batteryChargeLevel, batteryPercent } from './normalize/battery';
import { levelValue, occupancyValue, reachableValue } from './normalize/binary';
import { energyValue, milliToUnit } from './normalize/electrical';
import { detectCounterEvent, WRAP_THRESHOLD } from './normalize/energy-counter';
import { healthStateValue, valueQualityValue } from './normalize/health';
import { humidityValue, temperatureValue } from './normalize/measurement';
import { toInteger, type NormalizeContext } from './normalize/values';

const none = () => undefined;
const context = (state: NormalizeContext['health'] = null, qualities: NormalizeContext['qualities'] = []) => ({
  health: state,
  qualities,
});
const reading = (values: Record<string, unknown>) => (key: string) => values[key];
const AT = '2026-12-03T08:00:00.000Z';

describe('value normalization', () => {
  it('reads 64-bit integers from numbers and from the decimal strings above 2^53', () => {
    expect(toInteger(42)).toBe(42n);
    expect(toInteger('9223372036854775807')).toBe(9_223_372_036_854_775_807n);
    expect(toInteger(1.5)).toBeNull();
    expect(toInteger('12a')).toBeNull();
    expect(toInteger({})).toBeNull();
  });

  it('converts temperature and humidity hundredths and uses the device bounds as constraints', () => {
    expect(temperatureValue(2_140, reading({ minMeasuredValue: -500, maxMeasuredValue: 6_000 }), context())).toEqual({
      value: 21.4,
      unknownReason: null,
      constraints: { min: -5, max: 60, step: 0.01 },
    });
    expect(temperatureValue(-2_000, none, context())).toMatchObject({ value: -20, constraints: { min: -273.15 } });
    expect(temperatureValue(7_000, reading({ maxMeasuredValue: 6_000 }), context())).toMatchObject({
      value: null,
      unknownReason: 'out_of_range',
    });
    expect(temperatureValue(null, none, context())).toMatchObject({ value: null, unknownReason: 'null_from_device' });
    expect(temperatureValue(undefined, none, context())).toMatchObject({ unknownReason: 'not_reported' });
    expect(humidityValue(4_550, none, context())).toMatchObject({ value: 45.5, constraints: { min: 0, max: 100 } });
    expect(humidityValue(10_001, none, context())).toMatchObject({ unknownReason: 'out_of_range' });
    // A device bound that is itself malformed or null falls back to the cluster's range.
    expect(humidityValue(500, reading({ minMeasuredValue: 'x', maxMeasuredValue: null }), context())).toMatchObject({
      value: 5,
      constraints: { min: 0, max: 100 },
    });
  });

  it('converts the battery percentage from half percents and keeps unknowns explicit', () => {
    expect(batteryPercent(200, none, context())).toMatchObject({ value: 100 });
    expect(batteryPercent(1, none, context())).toMatchObject({ value: 0.5 });
    expect(batteryPercent(201, none, context())).toMatchObject({ value: null, unknownReason: 'out_of_range' });
    expect(batteryPercent(null, none, context())).toMatchObject({ value: null, unknownReason: 'null_from_device' });
    expect(batteryPercent(undefined, none, context())).toMatchObject({ value: null, unknownReason: 'not_reported' });
    expect(batteryChargeLevel(2, none, context())).toMatchObject({ value: 'critical' });
    expect(batteryChargeLevel(3, none, context())).toMatchObject({ unknownReason: 'out_of_range' });
    expect(batteryChargeLevel('ok', none, context())).toMatchObject({ unknownReason: 'malformed' });
  });

  it('converts milli units and energy, with periods, and refuses negative energy', () => {
    expect(milliToUnit(-1_500, none, context())).toMatchObject({ value: -1.5 });
    expect(milliToUnit('nope', none, context())).toMatchObject({ unknownReason: 'malformed' });
    // 2^53 + 1 mWh: beyond a safe JSON number, sent as a decimal string, and every mWh kept.
    expect(energyValue({ energy: '9007199254740993' }, none, context()).value).toBeCloseTo(9_007_199_254.740993, 6);
    // Above the struct's 2^62 mWh cap, even when it fits a 20-digit string.
    expect(energyValue({ energy: '12345678901234567890' }, none, context())).toMatchObject({
      value: null,
      unknownReason: 'out_of_range',
    });
    expect(energyValue({ energy: 12_345_000 }, none, context())).toMatchObject({ value: 12.345 });
    expect(energyValue({ energy: -1 }, none, context())).toMatchObject({ value: null, unknownReason: 'out_of_range' });
    expect(energyValue([1], none, context())).toMatchObject({ unknownReason: 'malformed' });
    expect(energyValue({ energy: 1_000, startSystime: 5, endSystime: 9 }, none, context())).toMatchObject({
      value: 0.001,
      period: { startTimestamp: null, endTimestamp: null, startSystime: 5, endSystime: 9 },
    });
  });

  it('reads occupancy from a bitmap number or object, and a level in its range', () => {
    expect(occupancyValue(1, none, context())).toMatchObject({ value: true });
    expect(occupancyValue(0b10, none, context())).toMatchObject({ value: false });
    expect(occupancyValue({ occupied: true }, none, context())).toMatchObject({ value: true });
    expect(occupancyValue({ occupied: 'yes' }, none, context())).toMatchObject({ unknownReason: 'malformed' });
    expect(occupancyValue(-1, none, context())).toMatchObject({ unknownReason: 'malformed' });
    expect(levelValue(254, none, context())).toMatchObject({ value: 254 });
    expect(levelValue(255, none, context())).toMatchObject({ unknownReason: 'out_of_range' });
  });

  it('combines the Reachable attribute with node health', () => {
    const health = (state: string) => context({ state: state as never });
    expect(reachableValue(true, none, health('unreachable'))).toMatchObject({ value: false });
    expect(reachableValue(true, none, health('detached'))).toMatchObject({ value: false });
    expect(reachableValue(false, none, health('reachable'))).toMatchObject({ value: false });
    expect(reachableValue(undefined, none, health('sleeping'))).toMatchObject({ value: true });
    expect(reachableValue(undefined, none, context())).toMatchObject({ value: null, unknownReason: 'not_reported' });
    expect(reachableValue(null, none, health('stale'))).toMatchObject({ unknownReason: 'null_from_device' });
    expect(reachableValue(3, none, health('reachable'))).toMatchObject({ unknownReason: 'malformed' });
  });

  it('reports the node health and the worst value quality', () => {
    expect(healthStateValue(undefined, none, context({ state: 'sleeping' }))).toMatchObject({ value: 'sleeping' });
    expect(healthStateValue(undefined, none, context())).toMatchObject({ unknownReason: 'not_reported' });
    expect(valueQualityValue(undefined, none, context(null, ['good', null, 'fault', 'uncertain']))).toMatchObject({
      value: 'fault',
    });
    expect(valueQualityValue(undefined, none, context(null, [null]))).toMatchObject({ value: 'unknown' });
  });
});

describe('cumulative energy counter events', () => {
  const struct = (energy: number | string, startTimestamp?: number) => ({ energy, startTimestamp });

  it('sees nothing while the counter goes on counting', () => {
    expect(detectCounterEvent(struct(1_000, 10), struct(2_000, 10), AT)).toBeNull();
    expect(detectCounterEvent(struct(1_000), struct(1_000), AT)).toBeNull();
  });

  it('calls a counter that goes down a reset, with the value before it', () => {
    expect(detectCounterEvent(struct(5_000_000), struct(10), AT)).toEqual({ kind: 'reset', previousValue: 5, at: AT });
  });

  it('calls a new start timestamp a reset even when the counter grew', () => {
    expect(detectCounterEvent(struct(1_000, 10), struct(9_000, 20), AT)).toMatchObject({ kind: 'reset' });
  });

  it('compares each start field only when both reports carry it', () => {
    // The device gained UTC time: a timestamp appears next to the same systime. The counter only grew.
    expect(
      detectCounterEvent(
        { energy: 5_000, startSystime: 100 },
        { energy: 6_000, startTimestamp: 1_700_000_000, startSystime: 100 },
        AT,
      ),
    ).toBeNull();
    expect(
      detectCounterEvent({ energy: 5_000, startSystime: 100 }, { energy: 6_000, startSystime: 200 }, AT),
    ).toMatchObject({ kind: 'reset' });
  });

  it('calls a fall from the top half of the Matter energy range (0 to 2^62) a wrap', () => {
    // Matter caps the energy field at 2^62, so a conformant counter wraps below the int64 limit.
    const nearMatterMax = (2n ** 62n - 1_000n).toString();
    expect(detectCounterEvent(struct(nearMatterMax), struct(5), AT)).toMatchObject({ kind: 'wrap' });
    expect(detectCounterEvent(struct(WRAP_THRESHOLD.toString()), struct(5), AT)).toMatchObject({ kind: 'wrap' });
    const top = (2n ** 63n - 1n).toString();
    expect(detectCounterEvent(struct(top), struct(5), AT)).toMatchObject({ kind: 'wrap' });
    expect(detectCounterEvent(struct((WRAP_THRESHOLD - 1n).toString()), struct(5), AT)).toMatchObject({
      kind: 'reset',
    });
  });

  it('ignores values it cannot read', () => {
    expect(detectCounterEvent(null, struct(5), AT)).toBeNull();
    expect(detectCounterEvent(struct(5), { energy: 'x' }, AT)).toBeNull();
  });
});
