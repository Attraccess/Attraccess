// One connection per printer in this API process. Everything that wants to know what a printer does listens here.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT } from '../constants';
import {
  DEFAULT_TIMING,
  offlineSnapshot,
  type DriverContext,
  type DriverTiming,
  type PrinterConnection,
  type PrinterDriver,
  type PrinterSnapshot,
} from '../drivers/contract';
import { driverById } from '../drivers/registry';
import type { PrinterRow } from '../storage';
import { PrinterStore } from './store';

export interface SnapshotChange {
  printerId: number;
  previous: PrinterSnapshot;
  snapshot: PrinterSnapshot;
  /** The first time the printer was heard since this process (or the connection) started. */
  first: boolean;
}

export type SnapshotListener = (change: SnapshotChange) => void;

interface Entry {
  connection: PrinterConnection;
  driver: PrinterDriver;
  /** Everything a changed value of which needs a new connection. */
  signature: string;
  heard: boolean;
  last: PrinterSnapshot;
}

@Injectable()
export class PrinterConnections implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly entries = new Map<number, Entry>();
  private readonly listeners = new Set<SnapshotListener>();
  private stopWatching: (() => void) | null = null;
  private stopped = false;
  timing: DriverTiming = DEFAULT_TIMING;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
  ) {}

  driverContext(): DriverContext {
    return {
      logger: {
        debug: (message) => this.context.logger.debug?.(message),
        warn: (message) => this.context.logger.warn?.(message),
      },
      timing: this.timing,
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    this.stopped = false;
    this.stopWatching = this.store.onChange((id) => void this.sync(id));
    try {
      for (const row of await this.store.list()) this.open(row);
    } catch (error) {
      this.context.logger.error?.(`Printers could not be read: ${error instanceof Error ? error.message : error}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    this.stopWatching?.();
    await Promise.all([...this.entries.keys()].map((id) => this.drop(id)));
    this.listeners.clear();
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshot(printerId: number): PrinterSnapshot {
    return this.entries.get(printerId)?.last ?? offlineSnapshot();
  }

  connection(printerId: number): PrinterConnection | null {
    return this.entries.get(printerId)?.connection ?? null;
  }

  driverOf(printerId: number): PrinterDriver | null {
    return this.entries.get(printerId)?.driver ?? null;
  }

  private signatureOf(row: PrinterRow): string {
    return JSON.stringify([row.driver, row.host, row.port, row.options, row.secrets, row.pinnedCertificate]);
  }

  /** Brings the connection of one printer in line with what is stored. */
  async sync(printerId: number): Promise<void> {
    const row = await this.store.get(printerId);
    if (!row) return this.drop(printerId);
    if (this.entries.get(printerId)?.signature === this.signatureOf(row)) return;
    await this.drop(printerId);
    this.open(row);
  }

  private open(row: PrinterRow): void {
    if (this.stopped || this.entries.has(row.id)) return;
    const driver = driverById(row.driver);
    if (!driver) return void this.context.logger.warn?.(`Printer ${row.id} has the unknown driver ${row.driver}`);
    const entry = {
      driver,
      signature: this.signatureOf(row),
      heard: false,
      last: offlineSnapshot(),
    } as Entry;
    this.entries.set(row.id, entry);
    entry.connection = driver.connect(this.store.configOf(row), this.driverContext(), (snapshot) =>
      this.publish(row.id, entry, snapshot),
    );
  }

  private publish(printerId: number, entry: Entry, snapshot: PrinterSnapshot): void {
    if (this.entries.get(printerId) !== entry) return;
    const previous = entry.last;
    const first = !entry.heard && snapshot.online;
    entry.last = snapshot;
    entry.heard ||= snapshot.online;
    for (const listener of this.listeners) {
      try {
        listener({ printerId, previous, snapshot, first });
      } catch (error) {
        this.context.logger.warn?.(`Printer listener failed: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  private async drop(printerId: number): Promise<void> {
    const entry = this.entries.get(printerId);
    if (!entry) return;
    this.entries.delete(printerId);
    await entry.connection?.close().catch(() => undefined);
    for (const listener of this.listeners)
      listener({ printerId, previous: entry.last, snapshot: offlineSnapshot(), first: false });
  }
}
