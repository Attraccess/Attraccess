// Blocks the machine while its printer reports a serious error, or (when switched on) while it is away.
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { HEALTH_KEY_ERROR, HEALTH_KEY_OFFLINE, OFFLINE_HEALTH_DELAY_MS, PLUGIN_CONTEXT } from '../constants';
import type { PrinterSnapshot } from '../drivers/contract';
import type { PrinterRow } from '../storage';
import { PrinterConnections } from './connections.service';
import { PrinterStore } from './store';

@Injectable()
export class PrinterHealth implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly offlineTimers = new Map<number, NodeJS.Timeout>();
  private readonly reported = new Map<string, string>();
  private stopListening: (() => void)[] = [];
  offlineDelayMs = OFFLINE_HEALTH_DELAY_MS;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
  ) {}

  onModuleInit(): void {
    this.stopListening = [
      this.connections.subscribe(({ printerId, snapshot }) => void this.evaluate(printerId, snapshot)),
      this.store.onChange((printerId) => void this.evaluate(printerId, this.connections.snapshot(printerId))),
    ];
  }

  /** Entries of machines that lost their printer while this instance was not running. */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const assigned = new Set((await this.store.list()).map((printer) => printer.resourceId));
      for (const entry of (await this.context.resourceHealth?.list()) ?? [])
        if (!assigned.has(entry.resourceId)) await this.context.resourceHealth?.clear(entry.resourceId, entry.key);
    } catch (error) {
      this.warn(error);
    }
  }

  onModuleDestroy(): void {
    for (const stop of this.stopListening.splice(0)) stop();
    for (const timer of this.offlineTimers.values()) clearTimeout(timer);
    this.offlineTimers.clear();
  }

  private warn(error: unknown): void {
    this.context.logger.warn?.(`Machine health could not be set: ${error instanceof Error ? error.message : error}`);
  }

  /** Removes what this plugin said about a machine, when its printer is deleted or moves away. */
  async release(resourceId: number): Promise<void> {
    for (const key of [HEALTH_KEY_ERROR, HEALTH_KEY_OFFLINE]) {
      this.reported.delete(`${resourceId}:${key}`);
      await this.context.resourceHealth?.clear(resourceId, key).catch((error) => this.warn(error));
    }
  }

  private async set(resourceId: number, key: string, reason: string | null): Promise<void> {
    const id = `${resourceId}:${key}`;
    const value = reason ?? '';
    if (this.reported.get(id) === value) return;
    this.reported.set(id, value);
    try {
      if (reason === null) await this.context.resourceHealth?.clear(resourceId, key);
      else await this.context.resourceHealth?.report({ resourceId, key, status: 'unhealthy', reason });
    } catch (error) {
      this.reported.delete(id);
      this.warn(error);
    }
  }

  private errorReason(printer: PrinterRow, snapshot: PrinterSnapshot): string | null {
    const fault = snapshot.faults.find((item) => item.severity === 'serious');
    if (!printer.blockOnError || (!fault && snapshot.state !== 'error')) return null;
    return `${printer.name}: ${fault?.text ?? 'the printer reports an error'}`;
  }

  private async evaluate(printerId: number, snapshot: PrinterSnapshot): Promise<void> {
    const printer = await this.store.get(printerId);
    if (!printer?.resourceId) return;
    const resourceId = printer.resourceId;
    if (snapshot.online) {
      clearTimeout(this.offlineTimers.get(printerId));
      this.offlineTimers.delete(printerId);
      await this.set(resourceId, HEALTH_KEY_OFFLINE, null);
      await this.set(resourceId, HEALTH_KEY_ERROR, this.errorReason(printer, snapshot));
      return;
    }
    // Offline says nothing about an error: an existing error entry stays until the printer answers again.
    if (!printer.blockOnOffline) return this.set(resourceId, HEALTH_KEY_OFFLINE, null);
    if (this.offlineTimers.has(printerId)) return;
    const timer = setTimeout(() => {
      this.offlineTimers.delete(printerId);
      if (!this.connections.snapshot(printerId).online)
        void this.set(resourceId, HEALTH_KEY_OFFLINE, `${printer.name}: the printer is not reachable`);
    }, this.offlineDelayMs);
    timer.unref();
    this.offlineTimers.set(printerId, timer);
  }
}
