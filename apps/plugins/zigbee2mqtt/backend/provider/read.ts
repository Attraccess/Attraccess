// "Read now": asks the device with `get` and waits for a report made after the request.
import { unavailableReading, type DeviceReading, type DeviceReadRequest } from '@attraccess/plugins-backend-sdk';
import type { BridgesService } from '../bridge/bridges.service';
import type { Reason } from '../reasons';
import type { Json } from '../z2m/json';
import { isPublishable } from '../z2m/topics';
import { nameOfLocated, readingOf } from './describe';
import { modelOf } from './models';

const unavailable = (reason: Reason) => unavailableReading(reason);

/** What every message brings along, whatever it is about. */
const ALWAYS_NEW: ReadonlySet<string> = new Set(['last_seen', 'elapsed', 'linkquality']);

const changedBetween = (before: Json, now: Json): string[] =>
  Object.keys(now).filter((key) => !ALWAYS_NEW.has(key) && JSON.stringify(before[key]) !== JSON.stringify(now[key]));

/**
 * Zigbee2MQTT repeats every value it has cached with each report, so the first report after a request may be about
 * something else and still hold the old value. A report that follows shortly after replaces it. When only another value
 * changed, nobody can tell whether the device answered: the reading then says that it is not known to be fresh.
 */
export async function readState(
  bridges: BridgesService,
  { deviceId, part, state, timeoutMs }: DeviceReadRequest,
): Promise<DeviceReading> {
  const located = bridges.locate(deviceId);
  if (!located) return unavailable('not_reported');
  const binding = modelOf(located).states.find((entry) => entry.part === part && entry.state.key === state);
  const name = nameOfLocated(located);
  if (!binding?.state.readable || !isPublishable(name)) return unavailable('not_reported');
  if (located.device?.disabled) return unavailable('disabled_in_zigbee2mqtt');
  const { connection } = located;
  if (!connection.online) return unavailable('device_unreachable');
  // The answer would not be JSON, so it could not be read.
  if (connection.inventory?.info?.jsonDisabled) return unavailable('json_disabled');

  let answer: DeviceReading | null = null;
  let before = connection.states.get(name) ?? {};
  let finish = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    let quiet: NodeJS.Timeout | null = null;
    const timer = setTimeout(() => finish(), Math.max(1, timeoutMs * bridges.timings.actionShare));
    const off = connection.on((change) => {
      if (change.kind !== 'state' || change.retained || change.name !== name) return;
      if (!Object.hasOwn(change.values, binding.property)) return;
      const now = connection.states.get(name) ?? {};
      const changed = changedBetween(before, now);
      before = now;
      const isAnswer = changed.length === 0 || changed.includes(binding.property);
      // One that did answer is not in doubt again because something else is reported after it.
      const freshness = isAnswer || answer?.freshness === 'fresh' ? 'fresh' : 'unknown';
      // It was just asked for.
      answer = { ...readingOf(binding, connection, name), observedAt: new Date().toISOString(), freshness };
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
    return unavailable('device_unreachable');
  }
  await done;
  return answer ?? unavailable('timeout');
}
