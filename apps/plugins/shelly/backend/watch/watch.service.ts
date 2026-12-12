// The Shellys a flow waits for a change of (ATT-1566). Only these get a connection or a poll, one per device whatever
// number of nodes name it; without any there is no background traffic.
import { createHash } from 'node:crypto';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { shellyRpcUrl } from '../communication/rpc-socket';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import type { DeviceWatcher, Observation, WatchedDevice, WatcherContext } from './device-watcher';
import { Gen1Watcher } from './gen1-watcher';
import { Gen2Watcher } from './gen2-watcher';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

export interface WatchListener {
  onStatus(device: WatchedDevice, observation: Observation): void;
  /** Nothing is known about the device until its next status, which tells what it is, not what changed. */
  onUnavailable(deviceId: number): void;
}

interface Watched {
  device: ShellyDevice;
  /** Where and how the device is reached; another one means another connection. */
  signature: string;
  watcher: DeviceWatcher | null;
  latest: Observation | null;
}

@Injectable()
export class ShellyDeviceWatchService implements OnModuleDestroy {
  private wanted: ReadonlySet<number> = new Set();
  private readonly watched = new Map<number, Watched>();
  private listener: WatchListener | null = null;
  private syncing: Promise<void> | null = null;
  private syncAgain = false;
  private closed = false;
  private readonly stopListening: () => void;
  /** Where a device's RPC channel is; replaceable in tests. */
  rpcUrl: (ipAddress: string) => string = shellyRpcUrl;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellyDeviceApiService) private readonly deviceApi: ShellyDeviceApiService,
  ) {
    this.stopListening = registry.onChange((id) => {
      if (this.wanted.has(id)) void this.sync();
    });
  }

  onModuleDestroy(): void {
    this.closed = true;
    this.stopListening();
    for (const id of [...this.watched.keys()]) this.drop(id);
  }

  listen(listener: WatchListener): void {
    this.listener = listener;
  }

  /** Watches exactly these devices from now on, as the registry has them now. */
  watch(deviceIds: ReadonlySet<number>): Promise<void> {
    this.wanted = deviceIds;
    return this.sync();
  }

  /** The last status of a device that is reachable now. */
  latest(deviceId: number): { device: WatchedDevice; observation: Observation } | null {
    const entry = this.watched.get(deviceId);
    return entry?.latest ? { device: entry.device as WatchedDevice, observation: entry.latest } : null;
  }

  /** Never rejects: a device that could not be looked up keeps the watcher it has until the next try. */
  private sync(): Promise<void> {
    if (this.syncing) {
      this.syncAgain = true;
      return this.syncing;
    }
    this.syncing = this.syncAll().finally(() => (this.syncing = null));
    return this.syncing;
  }

  private async syncAll(): Promise<void> {
    do {
      this.syncAgain = false;
      for (const id of [...this.watched.keys()]) if (!this.wanted.has(id)) this.drop(id);
      for (const id of this.wanted) {
        try {
          await this.syncDevice(id);
        } catch (error) {
          this.context.logger.warn?.(`Shelly device ${id} could not be looked up: ${String(error)}`);
        }
      }
    } while (this.syncAgain && !this.closed);
  }

  private async syncDevice(id: number): Promise<void> {
    const device = await this.registry.findById(id);
    const signature = device && (await this.signatureOf(device));
    if (this.closed || !this.wanted.has(id)) return;
    const entry = this.watched.get(id);
    if (entry && entry.signature === signature) {
      // A new name or model needs no new connection.
      entry.device = device as ShellyDevice;
      return;
    }
    if (entry) this.drop(id);
    if (device && signature) this.observe(device, signature);
  }

  private async signatureOf(device: ShellyDevice): Promise<string> {
    const password = device.authState === 'required' ? await this.registry.findAdminPassword(device.id) : null;
    const secret = password ? createHash('sha256').update(password.encrypted).digest('hex') : null;
    return JSON.stringify([device.ipAddress, device.generation, device.authState, secret]);
  }

  private observe(device: ShellyDevice, signature: string): void {
    const entry: Watched = { device, signature, watcher: null, latest: null };
    this.watched.set(device.id, entry);
    // Not a Shelly that was ever recognized: a probe on the Shelly page has to say how to talk to it.
    if (device.generation === null) return;
    try {
      entry.watcher = this.createWatcher(device as WatchedDevice, {
        onStatus: (observation) => {
          entry.latest = observation;
          this.listener?.onStatus(entry.device as WatchedDevice, observation);
        },
        onUnavailable: () => {
          entry.latest = null;
          this.listener?.onUnavailable(device.id);
        },
      });
      entry.watcher.start();
    } catch (error) {
      this.context.logger.warn?.(`Shelly device "${device.name}" cannot be observed: ${String(error)}`);
    }
  }

  private createWatcher(device: WatchedDevice, events: WatcherContext['events']): DeviceWatcher {
    const context: WatcherContext = {
      device,
      credentials: this.credentials,
      events,
      log: (message) => this.context.logger.warn?.(message),
    };
    return device.generation === 1
      ? new Gen1Watcher(context, this.deviceApi)
      : new Gen2Watcher(context, this.rpcUrl(device.ipAddress));
  }

  private drop(id: number): void {
    const entry = this.watched.get(id);
    this.watched.delete(id);
    entry?.watcher?.stop();
    this.listener?.onUnavailable(id);
  }
}
