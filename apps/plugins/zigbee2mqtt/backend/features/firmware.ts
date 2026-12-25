// Firmware updates as Zigbee2MQTT does them: progress is in the device's state, the result answers the request.
import { randomUUID } from 'node:crypto';
import type { BridgesService, LocatedDevice } from '../bridge/bridges.service';
import { asBadRequest, badRequest, OFFLINE } from '../refusals';
import { finite, record, text } from '../z2m/json';

const CHECK_TIMEOUT_MS = 60_000;
const UPDATE = 'device/ota_update/update';
const PREFIX = 'attraccess-ota:';

export interface FirmwareState {
  supported: boolean;
  /** `idle`, `available`, `updating` or `scheduled`; null until Zigbee2MQTT said something. */
  state: string | null;
  progress: number | null;
  remainingSeconds: number | null;
  installedVersion: string | null;
  latestVersion: string | null;
  /** Why the last update failed; null when it did not. */
  error: string | null;
  /** The last update that was started here finished, and nothing else is offered since. */
  updated: boolean;
  /** Zigbee2MQTT can be asked. */
  online: boolean;
}

const version = (value: unknown): string | null => (typeof value === 'number' ? String(value) : text(value, 60));

export class FirmwareUpdates {
  private readonly results = new Map<string, { error: string | null }>();
  private readonly stop: () => void;

  constructor(private readonly bridges: BridgesService) {
    this.stop = bridges.on((change) => {
      if (change.kind !== 'response' || change.command !== UPDATE) return;
      // A failed update answers without the device: the transaction names it.
      const transaction = text(change.payload['transaction']) ?? '';
      if (!transaction.startsWith(PREFIX)) return;
      const deviceId = transaction.slice(PREFIX.length).split(':')[0];
      const failed = change.payload['status'] !== 'ok';
      this.results.set(deviceId, { error: failed ? (text(change.payload['error']) ?? 'failed') : null });
    });
  }

  close(): void {
    this.stop();
  }

  private require(deviceId: string): LocatedDevice {
    const located = this.bridges.locate(deviceId);
    if (located?.device === undefined || !located.device.definition?.supportsOta) {
      throw badRequest({
        en: 'This device has no firmware updates.',
        de: 'Für dieses Gerät gibt es keine Firmware-Updates.',
      });
    }
    return located as LocatedDevice;
  }

  state(deviceId: string): FirmwareState {
    const located = this.bridges.locate(deviceId);
    const update = located?.device && record(located.connection.states.get(located.device.name)?.['update']);
    const result = this.results.get(deviceId);
    const phase = text(update?.['state'], 20);
    return {
      supported: located?.device?.definition?.supportsOta === true,
      state: phase,
      progress: finite(update?.['progress']),
      remainingSeconds: finite(update?.['remaining']),
      installedVersion: version(update?.['installed_version']),
      latestVersion: version(update?.['latest_version']),
      // Up to date after all, such as when it was updated from Zigbee2MQTT: the old failure is over.
      error: update?.['state'] === 'idle' ? null : (result?.error ?? null),
      updated: result?.error === null && phase === 'idle',
      online: located?.connection.online === true,
    };
  }

  async check(deviceId: string): Promise<{ available: boolean }> {
    const { connection } = this.require(deviceId);
    const data = await connection
      .request('device/ota_update/check', { id: deviceId }, CHECK_TIMEOUT_MS)
      .catch(asBadRequest);
    this.results.delete(deviceId);
    return { available: data['update_available'] === true };
  }

  /** Answered when the update ends, which takes up to hours: nothing waits for it here. */
  async install(deviceId: string): Promise<void> {
    const { connection } = this.require(deviceId);
    if (!connection.online) throw badRequest(OFFLINE);
    if (this.state(deviceId).state === 'updating') {
      throw badRequest({ en: 'An update is running already.', de: 'Es läuft bereits ein Update.' });
    }
    this.results.delete(deviceId);
    await connection
      .publish(`bridge/request/${UPDATE}`, { id: deviceId, transaction: `${PREFIX}${deviceId}:${randomUUID()}` })
      .catch(asBadRequest);
  }

  async abort(deviceId: string): Promise<void> {
    const { connection } = this.require(deviceId);
    await connection.publish(`bridge/request/${UPDATE}/abort`, { id: deviceId }).catch(asBadRequest);
  }
}
