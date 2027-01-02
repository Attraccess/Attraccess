// Blocks the machine while its printer reports a serious error, or (when switched on) while it is away.
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { PluginContext, PluginResourceHealthEntry } from '@attraccess/plugins-backend-sdk';
import { HEALTH_KEY_ERROR, HEALTH_KEY_OFFLINE, OFFLINE_HEALTH_DELAY_MS, PLUGIN_CONTEXT } from '../constants';
import type { PrinterSnapshot } from '../drivers/contract';
import type { PrinterRow } from '../storage';
import { PrinterConnections } from './connections.service';
import { PrinterStore } from './store';

/** Why the printer itself keeps the machine from being used, or null. */
function errorOf(snapshot: PrinterSnapshot): string | null {
  const fault = snapshot.faults.find((item) => item.severity === 'serious');
  if (!fault && snapshot.state !== 'error') return null;
  return fault?.text.en ?? 'the printer reports an error';
}

/** How often what is stored is compared with what is true: another API instance may have written it, or stopped. */
const CHECK_MS = OFFLINE_HEALTH_DELAY_MS / 3;

/** What is stored about the machine of a printer, as far as this instance knows. */
interface Reported {
  resourceId: number;
  reasons: Map<string, string | null>;
}

@Injectable()
export class PrinterHealth implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly offlineTimers = new Map<number, NodeJS.Timeout>();
  /** Since when this instance has no contact. */
  private readonly awaySince = new Map<number, number>();
  private readonly reported = new Map<number, Reported>();
  /** One printer's changes one after the other, so that the last one wins. */
  private readonly queues = new Map<number, Promise<void>>();
  private stopListening: (() => void)[] = [];
  private timer: NodeJS.Timeout | null = null;
  offlineDelayMs = OFFLINE_HEALTH_DELAY_MS;
  checkMs = CHECK_MS;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
  ) {}

  onModuleInit(): void {
    this.stopListening = [
      this.connections.subscribe(({ printerId, previous, snapshot }) => {
        // At once: the check may fail, and the next dropout must not count from this one.
        if (snapshot.online) this.disarm(printerId);
        if (previous.online !== snapshot.online || errorOf(previous) !== errorOf(snapshot)) void this.check(printerId);
      }),
      this.store.onChange((printerId) => void this.check(printerId)),
    ];
  }

  async onApplicationBootstrap(): Promise<void> {
    this.timer = setInterval(() => void this.reconcile(), this.checkMs);
    this.timer.unref();
    await this.reconcile();
  }

  /** Corrects what is stored: said before a restart, by another instance, or not at all because writing failed. */
  async reconcile(): Promise<void> {
    try {
      const entries = (await this.context.resourceHealth?.list()) ?? [];
      const printers = await this.store.list();
      const assigned = new Set(printers.map((printer) => printer.resourceId));
      for (const entry of entries)
        if (!assigned.has(entry.resourceId)) await this.context.resourceHealth?.clear(entry.resourceId, entry.key);
      for (const { id, resourceId } of printers)
        void this.queue(id, async () => {
          if (resourceId !== null) this.learn(id, resourceId, entries);
          await this.evaluate(id);
        });
    } catch (error) {
      this.warn(error);
    }
  }

  private learn(printerId: number, resourceId: number, entries: PluginResourceHealthEntry[]): void {
    const stored = new Map(
      entries.filter((entry) => entry.resourceId === resourceId).map(({ key, reason }) => [key, reason]),
    );
    const reasons = [HEALTH_KEY_ERROR, HEALTH_KEY_OFFLINE].map((key) => [key, stored.get(key) ?? null] as const);
    this.reported.set(printerId, { resourceId, reasons: new Map(reasons) });
  }

  onModuleDestroy(): void {
    for (const stop of this.stopListening.splice(0)) stop();
    if (this.timer) clearInterval(this.timer);
    for (const timer of this.offlineTimers.values()) clearTimeout(timer);
    this.offlineTimers.clear();
  }

  private warn(error: unknown): void {
    this.context.logger.warn?.(`Resource health could not be set: ${error instanceof Error ? error.message : error}`);
  }

  private queue(printerId: number, work: () => Promise<void>): Promise<void> {
    const next = (this.queues.get(printerId) ?? Promise.resolve())
      .then(work)
      .catch((error) => this.warn(error))
      .finally(() => {
        if (this.queues.get(printerId) === next) this.queues.delete(printerId);
      });
    this.queues.set(printerId, next);
    return next;
  }

  private check(printerId: number): Promise<void> {
    return this.queue(printerId, () => this.evaluate(printerId));
  }

  /** Removes what this plugin said about a machine, when its printer is deleted or moves away. */
  release(printerId: number, resourceId: number): Promise<void> {
    return this.queue(printerId, async () => {
      this.reported.delete(printerId);
      for (const key of [HEALTH_KEY_ERROR, HEALTH_KEY_OFFLINE])
        await this.context.resourceHealth?.clear(resourceId, key).catch((error) => this.warn(error));
    });
  }

  private async set(printer: PrinterRow, resourceId: number, key: string, reason: string | null): Promise<void> {
    let known = this.reported.get(printer.id);
    if (known?.resourceId !== resourceId)
      this.reported.set(printer.id, (known = { resourceId, reasons: new Map<string, string | null>() }));
    const text = reason && `${printer.name}: ${reason}`;
    if (known.reasons.get(key) === text) return;
    if (text === null) await this.context.resourceHealth?.clear(resourceId, key);
    else await this.context.resourceHealth?.report({ resourceId, key, status: 'unhealthy', reason: text });
    known.reasons.set(key, text);
  }

  private disarm(printerId: number): void {
    clearTimeout(this.offlineTimers.get(printerId));
    this.offlineTimers.delete(printerId);
    this.awaySince.delete(printerId);
  }

  private async evaluate(printerId: number): Promise<void> {
    const printer = await this.store.get(printerId);
    const resourceId = printer?.resourceId ?? null;
    const snapshot = this.connections.snapshot(printerId);
    const blocking = !!printer && (printer.blockOnOffline || printer.blockOnError);
    if (!blocking || resourceId === null || snapshot.online) this.disarm(printerId);
    if (!printer || resourceId === null) return void this.reported.delete(printerId);
    const error = printer.blockOnError && snapshot.online ? errorOf(snapshot) : null;
    if (snapshot.online) {
      if (printer.blockOnOffline || error) await this.seen(printer);
      await this.set(printer, resourceId, HEALTH_KEY_OFFLINE, null);
      await this.set(printer, resourceId, HEALTH_KEY_ERROR, error);
      return;
    }
    const contact = blocking ? this.contact(printer) : null;
    if (!printer.blockOnOffline) await this.set(printer, resourceId, HEALTH_KEY_OFFLINE, null);
    else if (contact?.gone) await this.set(printer, resourceId, HEALTH_KEY_OFFLINE, 'the printer is not reachable');
    else if (contact?.elsewhere) await this.set(printer, resourceId, HEALTH_KEY_OFFLINE, null);
    // Offline says nothing about an error, so it stays. But an unused resource whose printer is gone (switched off
    // with its session, say) must not stay blocked: only a new session could bring the printer back.
    const lift = !printer.blockOnError || (contact?.gone && (await this.unused(resourceId)));
    if (lift) await this.set(printer, resourceId, HEALTH_KEY_ERROR, null);
  }

  private async unused(resourceId: number): Promise<boolean> {
    return (await this.context.resourceAccess.getActiveSessions(resourceId)).length === 0;
  }

  /** Tells the other API instances that the printer is there. */
  private async seen(printer: PrinterRow): Promise<void> {
    if (Date.now() - (printer.lastSeenAt?.getTime() ?? 0) < this.checkMs / 2) return;
    await this.store.tables.printers.update({ id: printer.id }, { lastSeenAt: new Date() });
  }

  /**
   * For a printer this instance cannot reach. It is gone when no API instance has had contact for `offlineDelayMs`;
   * until then it looks again when that time is over.
   */
  private contact(printer: PrinterRow): { gone: boolean; elsewhere: boolean } {
    const now = Date.now();
    const since = this.awaySince.get(printer.id) ?? now;
    this.awaySince.set(printer.id, since);
    const lastSeen = printer.lastSeenAt?.getTime() ?? 0;
    const left = Math.max(since, lastSeen) + this.offlineDelayMs - now;
    if (left > 0) this.arm(printer.id, left);
    return { gone: left <= 0, elsewhere: lastSeen > since };
  }

  private arm(printerId: number, wait: number): void {
    if (this.offlineTimers.has(printerId)) return;
    const timer = setTimeout(() => {
      this.offlineTimers.delete(printerId);
      void this.check(printerId);
    }, wait);
    timer.unref();
    this.offlineTimers.set(printerId, timer);
  }
}
