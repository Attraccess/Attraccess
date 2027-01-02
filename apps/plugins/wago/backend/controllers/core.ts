/** What the parts of `WagoService` share: the tables, the live values, the locks and the change listeners. */
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import type { WagoConfigurationRevision } from '../configuration/revision.entity';
import { WagoLiveStore } from '../devices/live/store';
import { openWagoStorage, type WagoStorage } from '../storage';
import type { WagoController } from './entity';

/** Runs the operations under one key one after another, in the order they were asked for. */
export class KeyedLock {
  private readonly tails = new Map<number, Promise<void>>();

  has(key: number): boolean {
    return this.tails.has(key);
  }

  async run<T>(key: number, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(key, lock);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.tails.get(key) === lock) this.tails.delete(key);
    }
  }
}

export class WagoCore {
  /** What the controllers say; the live state and the device pages read it. */
  readonly values = new WagoLiveStore((message) => this.context.logger.warn(message));
  /** One configuration change of a controller at a time. */
  readonly configurationLocks = new KeyedLock();
  destroyed = false;
  private opened?: WagoStorage;
  private readonly controllersListeners = new Set<() => void>();

  constructor(readonly context: PluginContext) {}

  /** Opened on first use: the host storage is available only after plugin module construction completes. */
  get tables(): WagoStorage {
    return (this.opened ??= openWagoStorage(this.context));
  }

  /** Called after a controller was claimed, moved or removed, or answered to a configuration. */
  onControllersChanged(listener: () => void): () => void {
    this.controllersListeners.add(listener);
    return () => void this.controllersListeners.delete(listener);
  }

  controllersChanged(): void {
    for (const listener of [...this.controllersListeners]) listener();
  }

  async claimedController(id: number): Promise<WagoController> {
    const controller = await this.tables.controllers.get(id);
    if (!controller || controller.trustState !== 'claimed')
      throw new NotFoundException(`claimed WAGO controller ${id} not found`);
    if (!controller.mqttServerId) throw new ConflictException(`WAGO controller ${id} has no MQTT server`);
    return controller;
  }

  async appliedRevision(controllerId: number): Promise<WagoConfigurationRevision | null> {
    return this.tables.configurationRevisions.findOne({
      where: { controllerId, state: 'applied' },
      orderBy: [{ field: 'revision', direction: 'desc' }],
    });
  }
}
