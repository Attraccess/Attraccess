// "Read now": asks the device with `get` and waits for a report made after the request.
import { unavailableReading, type DeviceReading, type DeviceReadRequest } from '@attraccess/plugins-backend-sdk';
import type { BridgesService } from '../bridge/bridges.service';
import { isPublishable } from '../z2m/topics';
import { modelOf, nameOfLocated, readingOf } from './describe';

/**
 * Zigbee2MQTT repeats every value it has cached with each report, so the first report after a request may be about
 * something else and still hold the old value. A report that follows shortly after replaces it.
 */
export async function readState(
  bridges: BridgesService,
  { deviceId, part, state, timeoutMs }: DeviceReadRequest,
): Promise<DeviceReading> {
  const located = bridges.locate(deviceId);
  if (!located) return unavailableReading('not_reported');
  const binding = modelOf(located).states.find((entry) => entry.part === part && entry.state.key === state);
  const name = nameOfLocated(located);
  if (!binding?.state.readable || !isPublishable(name)) return unavailableReading('not_reported');
  const { connection } = located;
  if (!connection.online) return unavailableReading('device_unreachable');

  let answer: DeviceReading | null = null;
  let finish = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    let quiet: NodeJS.Timeout | null = null;
    const timer = setTimeout(() => finish(), Math.max(1, timeoutMs * bridges.timings.actionShare));
    const off = connection.on((change) => {
      if (change.kind !== 'state' || change.retained || change.name !== name) return;
      if (!(binding.property in change.values)) return;
      answer = readingOf(binding, connection, name);
      quiet ??= setTimeout(() => finish(), bridges.timings.readQuietMs);
    });
    finish = () => {
      clearTimeout(timer);
      if (quiet) clearTimeout(quiet);
      off();
      resolve();
    };
  });
  try {
    await connection.publish(`${name}/get`, { [binding.property]: '' });
  } catch {
    finish();
    return unavailableReading('device_unreachable');
  }
  await done;
  return answer ?? unavailableReading('timeout');
}
