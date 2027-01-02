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
  type PrinterSnapshot,
} from '../drivers/contract';
import { driverById } from '../drivers/registry';
import type { PrinterRow } from '../storage';
import { PrinterErrorTexts } from './error-texts.service';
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
  connection: PrinterConnection | null;
  /** Everything a changed value of which needs a new connection. */
  signature: string;
  heard: boolean;
  last: PrinterSnapshot;
  /** What the listeners know. */
  told: PrinterSnapshot;
  toldAt: number;
  timer: NodeJS.Timeout | null;
}

/** Other API instances change printers too: how often the stored ones are compared with what this one knows. */
const RECONCILE_MS = 30_000;

/** What has to be known at once. Temperatures and progress may wait a moment. */
const urgent = (snapshot: PrinterSnapshot): string =>
  JSON.stringify([
    snapshot.online,
    snapshot.state,
    snapshot.job,
    snapshot.faults.map((fault) => fault.code),
    snapshot.controllable,
    snapshot.light,
    snapshot.filament.operation,
    snapshot.filament.problem,
    snapshot.materials.map(({ slot, type, color, active }) => [slot, type, color, active]),
    [...snapshot.capabilities].sort(),
  ]);

@Injectable()
export class PrinterConnections implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly entries = new Map<number, Entry>();
  private readonly listeners = new Set<SnapshotListener>();
  /** Per printer, so that two changes in a row do not open two connections. */
  private readonly syncs = new Map<number, Promise<void>>();
  /** The stored printers as this instance last told of them. */
  private readonly known = new Map<number, string>();
  private stopWatching: (() => void) | null = null;
  private reconciling: NodeJS.Timeout | null = null;
  private stopped = false;
  timing: DriverTiming = DEFAULT_TIMING;
  /** The listeners hear about changes that are not urgent at most this often. */
  quietMs = 1000;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterErrorTexts) private readonly errorTexts: PrinterErrorTexts,
  ) {}

  driverContext(): DriverContext {
    return {
      logger: {
        debug: (message) => this.context.logger.debug?.(message),
        warn: (message) => this.context.logger.warn?.(message),
      },
      timing: this.timing,
      errorText: this.errorTexts.textOf,
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    this.stopped = false;
    this.stopWatching = this.store.onChange((id) => void this.sync(id));
    this.reconciling = setInterval(() => void this.reconcile(), RECONCILE_MS);
    this.reconciling.unref();
    try {
      for (const row of await this.store.list()) {
        this.known.set(row.id, this.describe(row));
        this.open(row);
      }
    } catch (error) {
      this.warn('Printers could not be read', error);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    this.stopWatching?.();
    if (this.reconciling) clearInterval(this.reconciling);
    this.listeners.clear();
    await Promise.all([...this.entries.keys()].map((id) => this.drop(id)));
  }

  private warn(what: string, error: unknown): void {
    this.context.logger.warn?.(`${what}: ${error instanceof Error ? error.message : error}`);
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

  private signatureOf(row: PrinterRow): string {
    return JSON.stringify([row.driver, row.host, row.port, row.options, row.secrets, row.pinnedCertificate]);
  }

  /** Everything people can change about a printer; its counters are not part of it. */
  private describe(row: PrinterRow): string {
    return JSON.stringify([
      this.signatureOf(row),
      row.name,
      row.model,
      row.resourceId,
      row.membersControl,
      row.membersUpload,
      row.membersCamera,
      row.noSessionAction,
      row.blockOnError,
      row.blockOnOffline,
    ]);
  }

  /** Follows what another API instance added, changed or deleted. */
  async reconcile(): Promise<void> {
    try {
      const rows = new Map((await this.store.list()).map((row) => [row.id, this.describe(row)]));
      const ids = new Set([...rows.keys(), ...this.known.keys()]);
      for (const id of ids) if (rows.get(id) !== this.known.get(id)) this.store.changed(id);
    } catch (error) {
      this.warn('Printers could not be read', error);
    }
  }

  /** Brings the connection of one printer in line with what is stored. */
  sync(printerId: number): Promise<void> {
    const next = (this.syncs.get(printerId) ?? Promise.resolve())
      .then(() => this.follow(printerId))
      .catch((error) => this.warn(`Printer ${printerId} could not be read`, error))
      .finally(() => {
        if (this.syncs.get(printerId) === next) this.syncs.delete(printerId);
      });
    this.syncs.set(printerId, next);
    return next;
  }

  private async follow(printerId: number): Promise<void> {
    const row = await this.store.get(printerId);
    if (row) this.known.set(printerId, this.describe(row));
    else this.known.delete(printerId);
    if (row && this.entries.get(printerId)?.signature === this.signatureOf(row)) return;
    await this.drop(printerId);
    if (row) this.open(row);
  }

  private open(row: PrinterRow): void {
    if (this.stopped || this.entries.has(row.id)) return;
    const driver = driverById(row.driver);
    if (!driver) return void this.context.logger.warn?.(`Printer ${row.id} has the unknown driver ${row.driver}`);
    const nothing = offlineSnapshot();
    const entry: Entry = {
      connection: null,
      signature: this.signatureOf(row),
      heard: false,
      last: nothing,
      told: nothing,
      toldAt: 0,
      timer: null,
    };
    this.entries.set(row.id, entry);
    try {
      entry.connection = driver.connect(this.store.configOf(row), this.driverContext(), (snapshot) =>
        this.publish(row.id, entry, snapshot),
      );
      // What the driver offers is known before the printer answers.
      if (!entry.heard) this.publish(row.id, entry, entry.connection.snapshot());
    } catch (error) {
      this.entries.delete(row.id);
      this.warn(`Printer ${row.id} could not be connected`, error);
    }
  }

  private publish(printerId: number, entry: Entry, snapshot: PrinterSnapshot): void {
    if (this.entries.get(printerId) !== entry) return;
    entry.last = snapshot;
    const wait = entry.toldAt + this.quietMs - Date.now();
    if (wait <= 0 || urgent(snapshot) !== urgent(entry.told)) return this.flush(printerId);
    entry.timer ??= setTimeout(() => this.flush(printerId), wait);
  }

  /** Tells the listeners at once what they may not have heard yet. */
  flush(printerId: number): void {
    const entry = this.entries.get(printerId);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    if (entry.told === entry.last) return;
    const previous = entry.told;
    const snapshot = entry.last;
    const first = !entry.heard && snapshot.online;
    entry.told = snapshot;
    entry.toldAt = Date.now();
    entry.heard ||= snapshot.online;
    this.tell({ printerId, previous, snapshot, first });
  }

  private tell(change: SnapshotChange): void {
    for (const listener of this.listeners) {
      try {
        listener(change);
      } catch (error) {
        this.warn('Printer listener failed', error);
      }
    }
  }

  private async drop(printerId: number): Promise<void> {
    const entry = this.entries.get(printerId);
    if (!entry) return;
    this.entries.delete(printerId);
    if (entry.timer) clearTimeout(entry.timer);
    await entry.connection?.close().catch(() => undefined);
    this.tell({ printerId, previous: entry.told, snapshot: offlineSnapshot(), first: false });
  }
}
