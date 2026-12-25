// The stored connections and the running ones, and where a device is.
import type { PluginContext, PluginStorageTablesApi } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { badRequest, conflict, notFound, type Text } from '../refusals';
import { zigbeeStorage, type BridgeRow } from '../storage';
import type { Z2mDevice, Z2mGroup } from '../z2m/messages';
import { baseTopic, baseTopicProblem } from '../z2m/topics';
import { BridgeConnection } from './connection';
import type { BridgeChange, BridgeConfig, Inventory } from './model';
import { TIMINGS, type Timings } from './timings';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
const PERSIST_AFTER_MS = 200;
const PICTURES_SETTING = 'pictures';
const CONNECTED_ALREADY: Text = {
  en: 'This installation is connected already.',
  de: 'Diese Installation ist bereits verbunden.',
};

export type LocatedDevice = { connection: BridgeConnection; device: Z2mDevice; group?: undefined };
export type LocatedGroup = { connection: BridgeConnection; group: Z2mGroup; device?: undefined };
export type Located = LocatedDevice | LocatedGroup;

export interface BridgeInput {
  name?: string | null;
  mqttServerId: number;
  baseTopic: string;
}

/** A group is named by the coordinator it lives on, so that it stays the same when the connection is set up again. */
export const groupDeviceId = (inventory: Inventory, group: Z2mGroup): string | null =>
  inventory.info?.coordinatorIeee ? `group-${inventory.info.coordinatorIeee}-${group.id}` : null;

const configOf = ({ id, name, mqttServerId, baseTopic: topic }: BridgeRow): BridgeConfig => ({
  id,
  name,
  mqttServerId,
  baseTopic: topic,
});

/** `source` is the connection a change comes from: friendly names are only unique within one installation. */
type ChangeListener = (change: BridgeChange | { kind: 'bridges' }, source?: BridgeConnection) => void;

@Injectable()
export class BridgesService implements OnModuleInit, OnModuleDestroy {
  private readonly tables: PluginStorageTablesApi<typeof zigbeeStorage.tables>;
  private readonly connections = new Map<number, BridgeConnection>();
  private readonly listeners = new Set<ChangeListener>();
  private readonly pending = new Map<number, { inventory: Inventory; timer: NodeJS.Timeout }>();
  private syncing: Promise<void> | null = null;
  private interval: NodeJS.Timeout | null = null;
  private picturesOn = true;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(TIMINGS) readonly timings: Timings,
  ) {
    this.tables = context.storage.open(zigbeeStorage);
  }

  async onModuleInit(): Promise<void> {
    await this.sync();
    this.interval = setInterval(
      () => void this.sync().catch((error) => this.context.logger.warn?.(`Zigbee2MQTT: ${String(error)}`)),
      this.timings.syncMs,
    );
    this.interval.unref?.();
  }

  onModuleDestroy(): void {
    if (this.interval) clearInterval(this.interval);
    for (const id of [...this.pending.keys()]) void this.flush(id);
    for (const connection of this.connections.values()) connection.stop();
    this.connections.clear();
    this.listeners.clear();
  }

  on(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private emit(change: BridgeChange | { kind: 'bridges' }, source?: BridgeConnection): void {
    for (const listener of [...this.listeners]) listener(change, source);
  }

  /** Runs what is stored and stops what is not any more. */
  sync(): Promise<void> {
    this.syncing ??= this.synchronize().finally(() => (this.syncing = null));
    return this.syncing;
  }

  private async synchronize(): Promise<void> {
    const rows = await this.tables.bridges.find();
    this.picturesOn = (await this.tables.settings.get({ key: PICTURES_SETTING }))?.value !== false;
    let changed = false;
    for (const [id, connection] of this.connections) {
      const row = rows.find((candidate) => candidate.id === id);
      if (row && row.mqttServerId === connection.config.mqttServerId && row.baseTopic === connection.config.baseTopic) {
        connection.config = configOf(row);
        continue;
      }
      connection.stop();
      this.connections.delete(id);
      changed = true;
    }
    for (const row of rows) {
      if (this.connections.has(row.id)) continue;
      this.run(row);
      changed = true;
    }
    if (changed) this.emit({ kind: 'bridges' });
  }

  private run(row: BridgeRow): void {
    const connection = new BridgeConnection(
      configOf(row),
      {
        mqtt: this.context.mqtt,
        logger: this.context.logger,
        timings: this.timings,
        persist: (id, inventory) => this.persist(id, inventory),
      },
      (row.inventory as Inventory | null) ?? null,
    );
    connection.on((change) => this.emit(change, connection));
    this.connections.set(row.id, connection);
    connection.start();
  }

  /** Written shortly after, so that a burst of messages is one write. */
  private persist(id: number, inventory: Inventory): void {
    const waiting = this.pending.get(id);
    if (waiting) return void (waiting.inventory = inventory);
    const timer = setTimeout(() => void this.flush(id), PERSIST_AFTER_MS);
    this.pending.set(id, { inventory, timer });
  }

  private async flush(id: number): Promise<void> {
    const waiting = this.pending.get(id);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    this.pending.delete(id);
    try {
      await this.tables.bridges.update({ id }, { inventory: waiting.inventory });
    } catch (error) {
      this.context.logger.warn?.(`Zigbee2MQTT: the device list could not be saved: ${String(error)}`);
    }
  }

  all(): BridgeConnection[] {
    return [...this.connections.values()].sort((a, b) => a.config.id - b.config.id);
  }

  require(id: number): BridgeConnection {
    const connection = this.connections.get(id);
    if (!connection) {
      throw notFound({
        en: 'This Zigbee2MQTT connection does not exist.',
        de: 'Diese Zigbee2MQTT-Verbindung gibt es nicht.',
      });
    }
    return connection;
  }

  /**
   * Where a device or group is. A device that moved to another installation is taken where it is heard now. Null when
   * no connection lists it; throws when one of them cannot say.
   */
  locate(deviceId: string): Located | null {
    const found = this.all().flatMap((connection): Located[] => {
      const inventory = connection.inventory;
      if (!inventory) return [];
      const device = inventory.devices.find((candidate) => candidate.ieee === deviceId);
      if (device) return [{ connection, device }];
      const group = inventory.groups.find((candidate) => groupDeviceId(inventory, candidate) === deviceId);
      return group ? [{ connection, group }] : [];
    });
    const chosen = found.find(({ connection }) => connection.online) ?? found[0];
    if (chosen) return chosen;
    this.assertKnown();
    return null;
  }

  assertKnown(): void {
    if (this.all().some((connection) => !connection.inventory)) {
      throw new Error('Zigbee2MQTT has not listed its devices yet.');
    }
  }

  async create(input: BridgeInput): Promise<BridgeConnection> {
    const values = await this.validated(input);
    const row = await this.tables.bridges.insert(values).catch((error) => {
      throw (error as { code?: string }).code === 'UNIQUE_VIOLATION' ? conflict(CONNECTED_ALREADY) : error;
    });
    await this.sync();
    return this.require(row.id);
  }

  async update(id: number, input: BridgeInput): Promise<BridgeConnection> {
    const current = this.require(id).config;
    const values = await this.validated(input);
    const moved = current.mqttServerId !== values.mqttServerId || current.baseTopic !== values.baseTopic;
    if (moved && this.all().some((other) => other.config.id !== id && sameInstallation(other.config, values))) {
      throw conflict(CONNECTED_ALREADY);
    }
    // Another place is another device list.
    await this.tables.bridges.update({ id }, { ...values, ...(moved ? { inventory: null } : {}) });
    await this.sync();
    return this.require(id);
  }

  async delete(id: number): Promise<void> {
    this.require(id);
    const waiting = this.pending.get(id);
    if (waiting) clearTimeout(waiting.timer);
    this.pending.delete(id);
    await this.tables.bridges.delete({ id });
    await this.sync();
  }

  private async validated(input: BridgeInput) {
    const topic = baseTopic(input.baseTopic);
    if (!topic) {
      const problem = baseTopicProblem(input.baseTopic) as Text;
      throw badRequest({
        en: `This is not a base topic: ${problem.en}.`,
        de: `Das ist kein Basis-Topic: ${problem.de}.`,
      });
    }
    if (!(await this.context.getMqttServerConfig(input.mqttServerId))) {
      throw badRequest({ en: 'This MQTT server does not exist.', de: 'Diesen MQTT-Server gibt es nicht.' });
    }
    return { name: input.name?.trim().slice(0, 100) || null, mqttServerId: input.mqttServerId, baseTopic: topic };
  }

  get pictures(): boolean {
    return this.picturesOn;
  }

  async setPictures(on: boolean): Promise<void> {
    await this.tables.settings.upsert({ key: PICTURES_SETTING, value: on }, { conflictOn: ['key'] });
    this.picturesOn = on;
    this.emit({ kind: 'bridges' });
  }
}

const sameInstallation = (
  a: { mqttServerId: number; baseTopic: string },
  b: { mqttServerId: number; baseTopic: string },
) => a.mqttServerId === b.mqttServerId && a.baseTopic === b.baseTopic;
