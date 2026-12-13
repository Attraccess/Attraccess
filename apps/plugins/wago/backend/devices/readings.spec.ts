import type { ChannelSample, SampleFreshness } from './live/model';
import { measuredValue, unitSymbol } from './measurement-unit';
import { channelReading } from './readings';

const sample = (changes: Partial<ChannelSample>) =>
  ({ value: true, timestamp: '2026-09-05T12:00:00.000Z', ...changes }) as ChannelSample;
const fresh: SampleFreshness = { available: true, stale: false, offline: false, connectionStale: false };

describe('channel readings', () => {
  it.each([
    { wire: 'milliwatt', sent: 1_234_500, value: 1_234.5 },
    { wire: 'millivolt', sent: 230_500, value: 230.5 },
    { wire: 'milliwatt-hour', sent: 1_234_000, value: 1_234 },
    // Too large for thousandths: the controller sends the whole unit.
    { wire: 'watt-hour', sent: 9_007_199_254_740_991, value: 9_007_199_254_740_991 },
    { wire: undefined, sent: 7, value: 7 },
  ])('turns $sent $wire into the configured unit', ({ wire, sent, value }) => {
    expect(measuredValue(sent, wire)).toBe(value);
    expect(channelReading(sample({ value: sent, unit: wire }), fresh, { unit: 'W', disabled: false })).toMatchObject({
      available: true,
      value,
      unit: 'W',
    });
  });

  it('names units with their symbol, and plain numbers with none', () => {
    expect([unitSymbol('watt-hour'), unitSymbol('percent'), unitSymbol('number'), unitSymbol(undefined)]).toEqual([
      ...['Wh', '%'],
      ...[null, null],
    ]);
  });

  it.each([
    { freshness: { ...fresh, available: false, offline: true }, reason: 'device_unreachable' },
    { freshness: { ...fresh, available: false, stale: true }, reason: 'stale' },
    { freshness: { ...fresh, available: false, connectionStale: true }, reason: 'stale' },
    { freshness: { ...fresh, available: false }, reason: 'not_reported' },
  ])('gives no value that does not count, and says why: $reason', ({ freshness, reason }) => {
    expect(channelReading(sample({}), freshness, { unit: null, disabled: false })).toMatchObject({
      available: false,
      value: null,
      reason,
    });
  });

  it('has no value before the first message and for a disabled channel', () => {
    expect(channelReading(null, null, { unit: 'W', disabled: false })).toMatchObject({ reason: 'not_reported' });
    expect(channelReading(null, null, { unit: 'W', disabled: true })).toMatchObject({ reason: 'channel_disabled' });
  });
});
