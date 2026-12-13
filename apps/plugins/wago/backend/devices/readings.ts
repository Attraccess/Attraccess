import { deviceReading, unavailableReading, type DeviceReading } from '@attraccess/plugins-backend-sdk';
import type { ChannelSample, SampleFreshness } from './live/model';
import { measuredValue } from './measurement-unit';

export type StateKey = 'output' | 'input' | 'measurement';

/** Outputs and inputs arrive together in a state message, measurements on their own. */
export const sampleCategory = (state: string): 'state' | 'measurement' =>
  state === 'measurement' ? 'measurement' : 'state';

function reasonOf({ offline, stale, connectionStale }: SampleFreshness): string {
  if (offline) return 'device_unreachable';
  return stale || connectionStale ? 'stale' : 'not_reported';
}

/** What is known about one state of a channel now. `disabled`: the configuration tells the controller not to read it. */
export function channelReading(
  sample: ChannelSample | null,
  freshness: SampleFreshness | null,
  { unit, disabled }: { unit: string | null; disabled: boolean },
): DeviceReading {
  if (disabled) return unavailableReading('channel_disabled', null, { unit });
  if (!sample || !freshness) return unavailableReading('not_reported', null, { unit });
  const value = typeof sample.value === 'number' ? measuredValue(sample.value, sample.unit) : (sample.value as boolean);
  const known = deviceReading(value, { unit, observedAt: sample.timestamp });
  return freshness.available ? known : unavailableReading(reasonOf(freshness), known);
}
