// Firmware updates as Zigbee2MQTT does them: progress is in the device's state, the result answers the request. Every
// instance hears requests and answers, so each of them knows how the last update ended.
import { randomUUID } from 'node:crypto';
import type { BridgesService, LocatedDevice } from '../bridge/bridges.service';
import type { BridgeConnection } from '../bridge/connection';
import { entryOf } from '../bridge/inventory';
import type { BridgeChange } from '../bridge/model';
import { asBadRequest, badRequest, OFFLINE } from '../refusals';
import { finite, record, text, type Json } from '../z2m/json';

const CHECK_TIMEOUT_MS = 60_000;
const CHECK = 'device/ota_update/check';
const UPDATE = 'device/ota_update/update';
const ABORT = `${UPDATE}/abort`;
const PREFIX = 'attraccess-ota:';

export interface FirmwareState {
  supported: boolean;
  /** `idle`, `available`, `updating` or `scheduled`; null until Zigbee2MQTT said something. */
  state: string | null;
  progress: number | null;
  remainingSeconds: number | null;
  installedVersion: string | null;
  latestVersion: string | null;
  /** Why the last update did not finish, in Zigbee2MQTT's words, also when it was aborted; null when it did. */
  error: string | null;
  /** Somebody stopped the last update, so that `error` is no failure. */
  aborted: boolean;
  /** The last update that was started here finished, and nothing else is offered since. */
  updated: boolean;
  /** Zigbee2MQTT can be asked. */
  online: boolean;
}

const version = (value: unknown): string | null => (typeof value === 'number' ? String(value) : text(value, 60));

/** The device a request or answer names, by address or by name; undefined when that connection does not list it. */
function deviceOf(connection: BridgeConnection, payload: Json): string | undefined {
  // A failed update answers without the device: the transaction names it.
  const transaction = text(payload['transaction']) ?? '';
  const id = transaction.startsWith(PREFIX)
    ? transaction.slice(PREFIX.length).split(':')[0]
    : (text(payload['id']) ?? text(record(payload['data'])?.['id']));
  if (!id) return undefined;
  const { inventory } = connection;
  return (entryOf(inventory, id)?.device ?? inventory?.devices.find((device) => device.name === id))?.ieee;
}

export class FirmwareUpdates {
  private readonly results = new Map<string, { error: string | null; aborted: boolean }>();
  /** Devices whose running update was asked to stop: it then answers with an error like any other. */
  private readonly aborting = new Set<string>();
  private readonly stop: () => void;

  constructor(private readonly bridges: BridgesService) {
    this.stop = bridges.on((change, source) => {
      if (!source || (change.kind !== 'request' && change.kind !== 'response')) return;
      if (change.command !== CHECK && change.command !== UPDATE && change.command !== ABORT) return;
      const deviceId = deviceOf(source, change.payload);
      if (deviceId) this.heard(deviceId, change);
    });
  }

  close(): void {
    this.stop();
  }

  private heard(deviceId: string, change: Extract<BridgeChange, { kind: 'request' | 'response' }>): void {
    const { kind, command, payload } = change;
    const ok = payload['status'] === 'ok';
    if (command === ABORT) {
      if (kind === 'request') this.aborting.add(deviceId);
      else if (!ok) this.aborting.delete(deviceId);
    } else if (command === CHECK) {
      if (kind === 'response' && ok) this.results.delete(deviceId);
    } else if (kind === 'request') {
      // One that starts anew: how the last one ended says nothing any more.
      this.results.delete(deviceId);
      this.aborting.delete(deviceId);
    } else if (text(payload['transaction'])?.startsWith(PREFIX)) {
      const error = ok ? null : (text(payload['error']) ?? 'failed');
      this.results.set(deviceId, { error, aborted: !ok && this.aborting.has(deviceId) });
      this.aborting.delete(deviceId);
    }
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
    const phase = text(update?.['state'], 20);
    const result = this.results.get(deviceId);
    // Up to date after all, such as when it was updated from Zigbee2MQTT: the old failure is over. While nothing is
    // known about the firmware, as while the connection is away, nothing is said about it either.
    const failure = phase !== null && phase !== 'idle' && result?.error ? result : null;
    return {
      supported: located?.device?.definition?.supportsOta === true,
      state: phase,
      progress: finite(update?.['progress']),
      remainingSeconds: finite(update?.['remaining']),
      installedVersion: version(update?.['installed_version']),
      latestVersion: version(update?.['latest_version']),
      error: failure?.error ?? null,
      aborted: failure?.aborted ?? false,
      updated: result?.error === null && phase === 'idle',
      online: located?.connection.online === true,
    };
  }

  async check(deviceId: string): Promise<{ available: boolean }> {
    const { connection } = this.require(deviceId);
    const data = await connection.request(CHECK, { id: deviceId }, CHECK_TIMEOUT_MS).catch(asBadRequest);
    return { available: data['update_available'] === true };
  }

  /** Answered when the update ends, which takes up to hours: nothing waits for it here. */
  async install(deviceId: string): Promise<LocatedDevice> {
    const located = this.require(deviceId);
    const { connection } = located;
    if (!connection.online) throw badRequest(OFFLINE);
    if (this.state(deviceId).state === 'updating') {
      throw badRequest({ en: 'An update is running already.', de: 'Es läuft bereits ein Update.' });
    }
    this.results.delete(deviceId);
    await this.ask(connection, UPDATE, deviceId);
    return located;
  }

  async abort(deviceId: string): Promise<void> {
    await this.ask(this.require(deviceId).connection, ABORT, deviceId);
  }

  private async ask(connection: BridgeConnection, command: string, id: string): Promise<void> {
    const transaction = `${PREFIX}${id}:${randomUUID()}`;
    await connection.publish(`bridge/request/${command}`, { id, transaction }).catch(asBadRequest);
  }
}
