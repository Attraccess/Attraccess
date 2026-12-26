// The stored connections and the running ones, and where a device is.
import type { PluginContext, PluginStorageTablesApi } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { badRequest, conflict, notFound, notListedYet, type Text } from '../refusals';
import { zigbeeStorage, type BridgeRow } from '../storage';
import type { Z2mDevice, Z2mGroup } from '../z2m/messages';
import { baseTopic, baseTopicProblem } from '../z2m/topics';
import { BridgeConnection } from './connection';
import { entryOf } from './inventory';
import { InventoryStore } from './inventory-store';
import type { BridgeChange, BridgeConfig } from './model';
import { TIMINGS, type Timings } from './timings';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
/** How old the names of the MQTT servers may be: resolving one also decrypts its credentials. */
const SERVER_NAMES_MS = 30_000;
const PICTURES_SETTING = 'pictures';
const CONNECTED_ALREADY: Text = {
  en: 'This installation is connected already.',
  de: 'Diese Installation ist bereits verbunden.',
};

export type LocatedDevice = { connection: BridgeConnection; device: Z2mDevice; group?: undefined };
type LocatedGroup = { connection: BridgeConnection; group: Z2mGroup; device?: undefined };
export type Located = LocatedDevice | LocatedGroup;

export interface BridgeInput {
  name?: string | null;
  mqttServerId: number;
  baseTopic: string;
}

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
  private readonly inventories: InventoryStore;
  private readonly serverNames = new Map<number, { name: string | null; at: number }>();
  /** The run that has not started yet, and the last one that did. */
  private nextSync: Promise<void> | null = null;
  private lastSync: Promise<void> = Promise.resolve();
  private closed = false;
  private interval: NodeJS.Timeout | null = null;
  private picturesOn = true;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(TIMINGS) readonly timings: Timings,
  ) {
    this.tables = context.storage.open(zigbeeStorage);
    this.inventories = new InventoryStore(this.tables, context.logger);
  }

  async onModuleInit(): Promise<void> {
    await this.sync();
    this.interval = setInterval(
      () => void this.sync().catch((error) => this.context.logger.warn?.(`Zigbee2MQTT: ${String(error)}`)),
      this.timings.syncMs,
    );
    this.interval.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    if (this.interval) clearInterval(this.interval);
    for (const connection of this.connections.values()) connection.stop();
    this.connections.clear();
    this.listeners.clear();
    await this.inventories.flushAll();
  }

  on(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private emit(change: BridgeChange | { kind: 'bridges' }, source?: BridgeConnection): void {
    for (const listener of [...this.listeners]) listener(change, source);
  }

  /**
   * Runs what is stored and stops what is not any more. One run at a time, and always one that starts after the call: a
   * running one may have read the storage before the change its caller waits for.
   */
  sync(): Promise<void> {
    this.nextSync ??= this.lastSync
      .catch(() => undefined)
      .then(() => {
        this.lastSync = this.nextSync ?? this.lastSync;
        this.nextSync = null;
        return this.synchronize();
      });
    return this.nextSync;
  }

  private async synchronize(): Promise<void> {
    const rows = await this.tables.bridges.find();
    await this.picturesEnabled();
    await this.refreshServerNames(rows.map((row) => row.mqttServerId));
    if (this.closed) return;
    let changed = false;
    for (const [id, connection] of [...this.connections]) {
      const row = rows.find((candidate) => candidate.id === id);
      if (row && sameInstallation(row, connection.config)) {
        connection.config = configOf(row);
        continue;
      }
      connection.stop();
      this.connections.delete(id);
      await this.inventories.drop(connection.config);
      changed = true;
    }
    for (const row of rows) {
      if (this.connections.has(row.id)) continue;
      await this.run(row);
      changed = true;
    }
    if (changed && !this.closed) this.emit({ kind: 'bridges' });
  }

  private async run(row: BridgeRow): Promise<void> {
    const config = configOf(row);
    const inventory = await this.inventories.load(config);
    if (this.closed) return;
    const connection = new BridgeConnection(
      config,
      {
        mqtt: this.context.mqtt,
        logger: this.context.logger,
        timings: this.timings,
        persist: (place, heard) => this.inventories.save(place, heard),
      },
      inventory,
    );
    connection.on((change) => this.emit(change, connection));
    this.connections.set(row.id, connection);
    connection.start();
  }

  private async refreshServerNames(ids: number[]): Promise<void> {
    const due = [...new Set(ids)].filter((id) => Date.now() - (this.serverNames.get(id)?.at ?? 0) > SERVER_NAMES_MS);
    await Promise.all(
      due.map(async (id) => {
        const config = await this.context.getMqttServerConfig(id).catch(() => null);
        this.serverNames.set(id, { name: config?.name?.trim() || null, at: Date.now() });
      }),
    );
  }

  /** What the MQTT server of a connection is called; null when that is not known. */
  serverName(mqttServerId: number): string | null {
    return this.serverNames.get(mqttServerId)?.name ?? null;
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
   * Where a device or group is. A device that moved to another installation is taken where it was heard last. Null when
   * no connection lists it; throws when one of them cannot say.
   */
  locate(deviceId: string): Located | null {
    const found = this.all().flatMap((connection): Located[] => {
      const entry = entryOf(connection.inventory, deviceId);
      return entry ? [{ connection, ...entry }] : [];
    });
    if (!found.length) {
      this.assertKnown();
      return null;
    }
    const online = found.filter(({ connection }) => connection.online);
    return (online.length ? online : found).reduce((last, next) => (heardAt(next) > heardAt(last) ? next : last));
  }

  assertKnown(): void {
    if (this.all().some((connection) => !connection.inventory)) throw notListedYet();
  }

  async create(input: BridgeInput): Promise<BridgeConnection> {
    const values = await this.validated(input);
    const row = await this.tables.bridges.insert(values).catch(asConflict);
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
    await this.tables.bridges.update({ id }, values).catch(asConflict);
    await this.sync();
    return this.require(id);
  }

  async delete(id: number): Promise<void> {
    this.require(id);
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

  /** As this instance last read it. */
  get pictures(): boolean {
    return this.picturesOn;
  }

  /** As it is stored now: another instance may have switched it. */
  async picturesEnabled(): Promise<boolean> {
    this.picturesOn = (await this.tables.settings.get({ key: PICTURES_SETTING }))?.value !== false;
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

function asConflict(error: unknown): never {
  throw (error as { code?: string }).code === 'UNIQUE_VIOLATION' ? conflict(CONNECTED_ALREADY) : error;
}

/** When a device or group last said something or joined, in milliseconds since 1970. */
const heardAt = ({ connection, device, group }: Located): number =>
  Math.max(connection.heard.get((device ?? group).name) ?? 0, device ? connection.joins.at(device.ieee) : 0);
