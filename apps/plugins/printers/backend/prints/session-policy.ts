// "Print without a session: tell or pause", which acts five minutes after the print began.
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { SESSION_GRACE_MS, type Clock } from '../constants';
import { PrinterNotifier } from '../notifications/notifier';
import { MANAGE_PRINTERS } from '../permissions';
import type { PrinterConnections } from '../printers/connections.service';
import type { PrinterStore } from '../printers/store';
import type { PrinterRow, PrintRow } from '../storage';
import { messageOf } from './message';

export class SessionPolicy {
  private readonly timers = new Map<number, NodeJS.Timeout>();

  constructor(
    private readonly context: PluginContext,
    private readonly store: PrinterStore,
    private readonly connections: PrinterConnections,
    private readonly notifier: PrinterNotifier,
    private readonly clock: Clock,
    /** Runs one after the other with the recording of the same printer. */
    private readonly queue: (printerId: number, work: () => Promise<void>) => void,
  ) {}

  stop(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  disarm(printerId: number): void {
    clearTimeout(this.timers.get(printerId));
    this.timers.delete(printerId);
  }

  arm(printer: PrinterRow, open: PrintRow): void {
    if (
      printer.noSessionAction === 'none' ||
      printer.resourceId === null ||
      open.usageId !== null ||
      open.policyHandledAt !== null ||
      this.timers.has(printer.id)
    )
      return;
    const wait = Math.max(0, open.startedAt.getTime() + SESSION_GRACE_MS - this.clock().getTime());
    const timer = setTimeout(() => {
      this.timers.delete(printer.id);
      this.queue(printer.id, () => this.enforce(printer.id, open.id));
    }, wait);
    timer.unref();
    this.timers.set(printer.id, timer);
  }

  private async enforce(printerId: number, printId: number): Promise<void> {
    const printer = await this.store.get(printerId);
    const open = await this.store.tables.prints.findOne({ where: { openKey: String(printerId) } });
    // The setting, the machine and the print may be others by now.
    if (!printer?.resourceId || printer.noSessionAction === 'none') return;
    if (open?.id !== printId || open.usageId !== null) return;
    if ((await this.context.resourceAccess.getActiveSessions(printer.resourceId)).length > 0) return;
    const pause = printer.noSessionAction === 'pause';
    const { online, state } = this.connections.snapshot(printerId);
    // Another instance may have contact; this one tries again with the next report.
    if (pause && (!online || state === 'paused')) return;
    const claimed = await this.store.tables.prints.update(
      { id: printId, policyHandledAt: null },
      { policyHandledAt: this.clock() },
    );
    if (!claimed || (pause && (await this.pause(printerId)))) return;
    await this.tellManagers(printer, printer.resourceId, open);
  }

  /** False when the printer goes on printing, as far as anybody can say. */
  private async pause(printerId: number): Promise<boolean> {
    const result = (await this.connections.connection(printerId)?.execute({ type: 'pause' })) ?? null;
    if (result?.outcome === 'confirmed' || result?.outcome === 'sent') return true;
    const why = result ? `${result.outcome}${result.reason ? ` (${result.reason})` : ''}` : 'no connection';
    this.context.logger.warn?.(`Printer ${printerId} was not paused for printing without a session: ${why}`);
    return false;
  }

  private async tellManagers(printer: PrinterRow, resourceId: number, open: PrintRow): Promise<void> {
    const { resources, users } = this.context.hostData;
    const [introducers, managers, names] = await Promise.all([
      resources.listIntroducerUserIds(resourceId),
      users.listIdsWithAnyPermission([MANAGE_PRINTERS]),
      resources.getNames([resourceId]),
    ]);
    await this.notifier.withoutSession(
      [...new Set([...introducers, ...managers])],
      messageOf(printer, open),
      names.get(resourceId) ?? printer.name,
    );
  }
}
