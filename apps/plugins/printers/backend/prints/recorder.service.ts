// Records every observed print once. With several API instances each one sees the same printer; unique keys and
// compare-and-set updates make sure a print, its material, its messages and its automatic pause happen once.
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  increment,
  PluginStorageUniqueViolation,
  SystemEvent,
  type DeviceEventOccurrence,
  type PluginContext,
  type SystemEventSubscription,
} from '@attraccess/plugins-backend-sdk';
import { PENDING_START_MS, PLUGIN_CONTEXT, PRINTERS_CLOCK, SESSION_GRACE_MS, type Clock } from '../constants';
import type { PrinterSnapshot } from '../drivers/contract';
import { PrinterNotifier, type PrintMessage } from '../notifications/notifier';
import { PrinterConnections, type SnapshotChange } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PendingStart, PrinterRow, PrintResult, PrintRow } from '../storage';
import { isActive, resultOf, sameJob, toMg, usedMaterial } from './material';

export const TICK_MS = 30_000;
const RETENTION_EVERY_MS = 6 * 3_600_000;

export interface PrintEvent {
  printerId: number;
  occurrence: DeviceEventOccurrence;
}

@Injectable()
export class PrintRecorder implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly queues = new Map<number, Promise<void>>();
  private readonly graceTimers = new Map<number, NodeJS.Timeout>();
  private readonly eventListeners = new Set<(event: PrintEvent) => void>();
  private readonly changeListeners = new Set<(printerId: number) => void>();
  private readonly subscriptions: SystemEventSubscription[] = [];
  private stopConnections: (() => void) | null = null;
  private timers: NodeJS.Timeout[] = [];

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterNotifier) private readonly notifier: PrinterNotifier,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.stopConnections = this.connections.subscribe((change) => this.handle(change));
    this.subscriptions.push(
      this.context.onEvent(SystemEvent.RESOURCE_USAGE_SESSION_STARTED, (event) => this.sessionStarted(event)),
      this.context.onEvent(SystemEvent.RESOURCE_USAGE_SESSION_TAKEN_OVER, (event) => this.sessionStarted(event)),
      this.context.onEvent(SystemEvent.RESOURCE_USAGE_SESSION_ENDED, async ({ resourceId }) => {
        const printer = await this.store.byResource(resourceId);
        if (printer) this.changed(printer.id);
      }),
    );
  }

  onApplicationBootstrap(): void {
    this.timers = [
      setInterval(() => this.tick(), TICK_MS),
      setInterval(() => void this.applyRetention(), RETENTION_EVERY_MS),
    ];
    for (const timer of this.timers) timer.unref();
    void this.applyRetention();
  }

  onModuleDestroy(): void {
    this.stopConnections?.();
    for (const subscription of this.subscriptions.splice(0)) subscription.off();
    for (const timer of [...this.timers, ...this.graceTimers.values()]) clearTimeout(timer);
    this.graceTimers.clear();
    this.eventListeners.clear();
    this.changeListeners.clear();
  }

  onEvent(listener: (event: PrintEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /** A counter or print row of this printer changed. */
  onChange(listener: (printerId: number) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private changed(printerId: number): void {
    for (const listener of this.changeListeners) listener(printerId);
  }

  /** Waits until everything that was handed in for this printer is stored. */
  idle(printerId: number): Promise<void> {
    return this.queues.get(printerId) ?? Promise.resolve();
  }

  private queue(printerId: number, work: () => Promise<void>): void {
    const next = (this.queues.get(printerId) ?? Promise.resolve()).then(work).catch((error) => {
      this.context.logger.warn?.(
        `Recording of printer ${printerId} failed: ${error instanceof Error ? error.message : error}`,
      );
    });
    this.queues.set(printerId, next);
  }

  handle({ printerId, previous, snapshot, first }: SnapshotChange): void {
    if (
      !first &&
      previous.online === snapshot.online &&
      previous.state === snapshot.state &&
      previous.progress === snapshot.progress &&
      previous.job?.fileName === snapshot.job?.fileName &&
      previous.job?.id === snapshot.job?.id &&
      Math.floor(previous.measuredGrams ?? -1) === Math.floor(snapshot.measuredGrams ?? -1)
    )
      return;
    this.queue(printerId, () => this.apply(printerId, snapshot, first));
  }

  private tick(): void {
    void this.store.list().then((printers) => {
      for (const { id } of printers) {
        const snapshot = this.connections.snapshot(id);
        if (snapshot.online && isActive(snapshot.state)) this.queue(id, () => this.apply(id, snapshot, false));
      }
    });
  }

  private openPrint(printerId: number): Promise<PrintRow | null> {
    return this.store.tables.prints.findOne({ where: { openKey: String(printerId) } });
  }

  private async apply(printerId: number, snapshot: PrinterSnapshot, first: boolean): Promise<void> {
    if (!snapshot.online) {
      // Time without contact is not counted as printing.
      await this.store.tables.prints.update({ openKey: String(printerId) }, { countedUntil: null });
      return;
    }
    const printer = await this.store.get(printerId);
    if (!printer || snapshot.state === null) return;
    let open = await this.openPrint(printerId);
    if (isActive(snapshot.state) && snapshot.job) {
      if (open && !sameJob(open, snapshot)) {
        await this.close(printer, open, snapshot, 'unknown', true);
        open = null;
      }
      // A print that was already running when this process started is no news.
      open ??= await this.create(printer, snapshot, !first);
      if (open) await this.update(printer, open, snapshot);
    } else if (open && !isActive(snapshot.state)) {
      const finalProgress = Math.max(open.progress, sameJob(open, snapshot) ? (snapshot.progress ?? 0) : 0);
      const result = sameJob(open, snapshot) ? resultOf(snapshot, finalProgress) : 'unknown';
      await this.close(printer, open, snapshot, result, first);
    }
  }

  /** The person and session of a new print: a start through Attraccess, else the only session on the machine. */
  private async attribute(printer: PrinterRow, fileName: string) {
    const pending = printer.pendingStart as PendingStart | null;
    const sessions = printer.resourceId ? await this.context.resourceAccess.getActiveSessions(printer.resourceId) : [];
    if (
      pending &&
      pending.fileName === fileName &&
      this.clock().getTime() - Date.parse(pending.at) < PENDING_START_MS
    ) {
      const session = sessions.find((candidate) => candidate.userId === pending.userId);
      return {
        userId: pending.userId,
        usageId: pending.usageId ?? session?.usageId ?? null,
        fileMg: pending.fileMg,
        fromAttraccess: true,
      };
    }
    const only = sessions.length === 1 ? sessions[0] : null;
    return { userId: only?.userId ?? null, usageId: only?.usageId ?? null, fileMg: null, fromAttraccess: false };
  }

  private async create(printer: PrinterRow, snapshot: PrinterSnapshot, live: boolean): Promise<PrintRow | null> {
    const { job, state } = snapshot;
    if (!job || !state) return null;
    const [last] = await this.store.tables.prints.find({
      where: { printerId: printer.id },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 1,
    });
    // A lagging instance still sees the print another one has just closed.
    if (
      last?.endedAt &&
      this.clock().getTime() - last.endedAt.getTime() < 90_000 &&
      sameJob({ ...last, progress: 0 }, snapshot) &&
      (snapshot.progress ?? 0) >= last.progress - 5 &&
      last.progress > 0
    )
      return null;
    const who = await this.attribute(printer, job.fileName);
    let row: PrintRow;
    try {
      row = await this.store.tables.prints.insert({
        printerId: printer.id,
        resourceId: printer.resourceId,
        userId: who.userId,
        usageId: who.usageId,
        fileName: job.fileName,
        jobKey: job.id,
        openKey: String(printer.id),
        state,
        startedAt: this.clock(),
        fileMg: who.fileMg,
      });
    } catch (error) {
      if (!(error instanceof PluginStorageUniqueViolation)) throw error;
      return this.openPrint(printer.id);
    }
    if (who.fromAttraccess) await this.store.tables.printers.update({ id: printer.id }, { pendingStart: null });
    if (live) this.emit(printer, row, 'started', `print:${row.id}:started`);
    if (row.fileMg === null) void this.learnMetadata(printer.id, row.id, job);
    this.changed(printer.id);
    return row;
  }

  /** Asks the printer about the file, without holding up the recording. */
  private async learnMetadata(printerId: number, printId: number, job: NonNullable<PrinterSnapshot['job']>) {
    const metadata = await this.connections
      .connection(printerId)
      ?.jobMetadata(job)
      .catch(() => null);
    const fileMg = toMg(metadata?.grams);
    if (fileMg === null) return;
    this.queue(printerId, async () => {
      const updated = await this.store.tables.prints.update({ id: printId, fileMg: null }, { fileMg });
      if (!updated) return;
      const snapshot = this.connections.snapshot(printerId);
      const printer = await this.store.get(printerId);
      const open = await this.openPrint(printerId);
      if (printer && open?.id === printId) await this.update(printer, open, snapshot);
      else if (printer) await this.settleClosed(printer, printId);
    });
  }

  /** A print that ended before the file's weight was known. */
  private async settleClosed(printer: PrinterRow, printId: number): Promise<void> {
    const row = await this.store.tables.prints.get(printId);
    if (!row || row.measured || row.fileMg === null) return;
    const usedMg = Math.max(row.usedMg ?? 0, Math.round((row.fileMg * row.progress) / 100));
    await this.store.tables.prints.update({ id: printId }, { usedMg });
    await this.count(printer.id, { ...row, usedMg });
    this.changed(printer.id);
  }

  private async update(printer: PrinterRow, open: PrintRow, snapshot: PrinterSnapshot): Promise<void> {
    const now = this.clock();
    const progress = Math.max(open.progress, snapshot.progress ?? 0);
    const material = usedMaterial(open, snapshot.measuredGrams, progress);
    const printing = snapshot.state === 'printing';
    const seconds =
      open.countedUntil && open.state === 'printing'
        ? Math.min(Math.floor((now.getTime() - open.countedUntil.getTime()) / 1000), (TICK_MS * 4) / 1000)
        : 0;
    const paused = snapshot.state === 'paused' && open.state !== 'paused';
    const resumed = printing && open.state === 'paused';
    const changed =
      progress !== open.progress ||
      snapshot.state !== open.state ||
      material.measured !== open.measured ||
      Math.abs((material.usedMg ?? -1000) - (open.usedMg ?? -1000)) >= 1000 ||
      (printing ? !open.countedUntil || seconds >= TICK_MS / 1000 : open.countedUntil !== null) ||
      (snapshot.job?.id !== undefined && snapshot.job?.id !== null && open.jobKey === null);
    if (!changed) return this.armGrace(printer, open);
    const pauses = open.pauses + (paused ? 1 : 0);
    const patch = {
      progress,
      state: snapshot.state ?? open.state,
      usedMg: material.usedMg,
      measured: material.measured,
      pauses,
      jobKey: open.jobKey ?? snapshot.job?.id ?? null,
      countedUntil: printing ? now : null,
      printingSeconds: open.printingSeconds + seconds,
    };
    // Compare-and-set on the time counted so far: two instances never count the same seconds.
    const wrote = await this.store.tables.prints.update(
      { id: open.id, openKey: String(printer.id), countedUntil: open.countedUntil, state: open.state },
      patch,
    );
    if (!wrote) return;
    if (seconds > 0) await this.store.tables.printers.update({ id: printer.id }, { printSeconds: increment(seconds) });
    const row: PrintRow = { ...open, ...patch };
    await this.count(printer.id, row);
    if (paused) {
      this.emit(printer, row, 'paused', `print:${row.id}:paused:${pauses}`);
      const fault = snapshot.faults.find((item) => item.severity !== 'info');
      if (fault && row.userId !== null) {
        const reason = { en: fault.text, de: fault.text };
        await this.notifier.problem(row.userId, this.message(printer, row), reason);
      }
    }
    if (resumed) this.emit(printer, row, 'resumed', `print:${row.id}:resumed:${pauses}`);
    this.armGrace(printer, row);
    this.changed(printer.id);
  }

  /** Adds what the print used since the last time to the printer's counter, which only grows. */
  private async count(printerId: number, row: PrintRow): Promise<void> {
    const { usedMg } = row;
    if (usedMg === null || usedMg <= row.countedMg) return;
    await this.context.persistence.transaction(async (scope) => {
      const claimed = await this.store.tables.prints.update(
        { id: row.id, countedMg: row.countedMg },
        { countedMg: usedMg },
        { scope },
      );
      if (claimed)
        await this.store.tables.printers.update(
          { id: printerId },
          { materialTotalMg: increment(usedMg - row.countedMg) },
          { scope },
        );
    });
  }

  private async close(
    printer: PrinterRow,
    open: PrintRow,
    snapshot: PrinterSnapshot,
    result: PrintResult,
    silent: boolean,
  ): Promise<void> {
    const now = this.clock();
    const progress =
      result === 'finished' ? 100 : Math.max(open.progress, sameJob(open, snapshot) ? (snapshot.progress ?? 0) : 0);
    const material = usedMaterial(open, sameJob(open, snapshot) ? snapshot.measuredGrams : null, progress);
    const seconds =
      open.countedUntil && open.state === 'printing'
        ? Math.min(Math.floor((now.getTime() - open.countedUntil.getTime()) / 1000), (TICK_MS * 4) / 1000)
        : 0;
    const patch = {
      openKey: null,
      result,
      state: result === 'unknown' ? open.state : result,
      progress,
      endedAt: now,
      usedMg: material.usedMg,
      measured: material.measured,
      countedUntil: null,
      printingSeconds: open.printingSeconds + seconds,
    };
    const closed = await this.store.tables.prints.update({ id: open.id, openKey: String(printer.id) }, patch);
    if (!closed) return;
    this.disarm(printer.id);
    if (seconds > 0) await this.store.tables.printers.update({ id: printer.id }, { printSeconds: increment(seconds) });
    const row: PrintRow = { ...open, ...patch };
    await this.count(printer.id, row);
    if (!silent && result !== 'unknown') this.emit(printer, row, result, `print:${row.id}:${result}`);
    await this.notifyEnd(printer, row, snapshot);
    this.changed(printer.id);
  }

  private async notifyEnd(printer: PrinterRow, row: PrintRow, snapshot: PrinterSnapshot): Promise<void> {
    if (row.userId === null || (row.result !== 'finished' && row.result !== 'failed')) return;
    const claimed = await this.store.tables.prints.update(
      { id: row.id, notifiedAt: null },
      { notifiedAt: this.clock() },
    );
    if (!claimed) return;
    if (row.result === 'finished') return this.notifier.finished(row.userId, this.message(printer, row));
    const fault = snapshot.faults.find((item) => item.severity === 'serious');
    await this.notifier.problem(row.userId, this.message(printer, row), {
      en: fault?.text ?? 'the print failed',
      de: fault?.text ?? 'der Druck ist fehlgeschlagen',
    });
  }

  private message(printer: PrinterRow, row: PrintRow): PrintMessage {
    return {
      printId: row.id,
      printerName: printer.name,
      fileName: row.fileName,
      url: printer.resourceId ? `/resources/${printer.resourceId}` : `/devices/printers/${printer.id}`,
    };
  }

  private emit(printer: PrinterRow, row: PrintRow, event: string, id: string): void {
    void this.nameOf(row.userId).then((userName) => {
      const minutes = Math.round(((row.endedAt ?? this.clock()).getTime() - row.startedAt.getTime()) / 60_000);
      const occurrence: DeviceEventOccurrence = {
        part: 'main',
        event,
        id,
        observedAt: this.clock().toISOString(),
        data: {
          file: row.fileName,
          durationMinutes: minutes,
          grams: row.usedMg === null ? null : row.usedMg / 1000,
          user: userName,
          userId: row.userId,
          printId: row.id,
          resourceId: row.resourceId,
        },
      };
      for (const listener of this.eventListeners) listener({ printerId: printer.id, occurrence });
    });
  }

  private async nameOf(userId: number | null): Promise<string | null> {
    if (userId === null) return null;
    const names = await this.context.hostData.users.getDisplayNames([userId]).catch(() => null);
    return names?.get(userId) ?? null;
  }

  private async sessionStarted(event: { resourceId: number; usageId: number; userId: number }): Promise<void> {
    const printer = await this.store.byResource(event.resourceId);
    if (!printer) return;
    this.queue(printer.id, async () => {
      const open = await this.openPrint(printer.id);
      if (!open) return;
      if (open.usageId === null && this.clock().getTime() - open.startedAt.getTime() <= SESSION_GRACE_MS) {
        if (open.userId !== null && open.userId !== event.userId) return;
        const claimed = await this.store.tables.prints.update(
          { id: open.id, usageId: null },
          { usageId: event.usageId, userId: event.userId },
        );
        if (claimed) this.disarm(printer.id);
      }
      this.changed(printer.id);
    });
  }

  private disarm(printerId: number): void {
    clearTimeout(this.graceTimers.get(printerId));
    this.graceTimers.delete(printerId);
  }

  /** "Print without a session: tell or pause" acts five minutes after the print began. */
  private armGrace(printer: PrinterRow, open: PrintRow): void {
    if (
      printer.noSessionAction === 'none' ||
      printer.resourceId === null ||
      open.usageId !== null ||
      open.policyHandledAt !== null ||
      this.graceTimers.has(printer.id)
    )
      return;
    const wait = Math.max(0, open.startedAt.getTime() + SESSION_GRACE_MS - this.clock().getTime());
    const timer = setTimeout(() => {
      this.graceTimers.delete(printer.id);
      this.queue(printer.id, () => this.enforceSession(printer.id, open.id));
    }, wait);
    timer.unref();
    this.graceTimers.set(printer.id, timer);
  }

  private async enforceSession(printerId: number, printId: number): Promise<void> {
    const printer = await this.store.get(printerId);
    const open = await this.openPrint(printerId);
    if (!printer?.resourceId || open?.id !== printId || open.usageId !== null) return;
    if ((await this.context.resourceAccess.getActiveSessions(printer.resourceId)).length > 0) return;
    const claimed = await this.store.tables.prints.update(
      { id: printId, policyHandledAt: null },
      { policyHandledAt: this.clock() },
    );
    if (!claimed) return;
    if (printer.noSessionAction === 'pause') {
      await this.connections.connection(printerId)?.execute({ type: 'pause' });
      return;
    }
    const recipients = await this.context.hostData.resources.listIntroducerUserIds(printer.resourceId);
    const names = await this.context.hostData.resources.getNames([printer.resourceId]);
    await this.notifier.withoutSession(
      recipients,
      this.message(printer, open),
      names.get(printer.resourceId) ?? printer.name,
    );
  }

  private async applyRetention(): Promise<void> {
    try {
      const { retentionDays } = await this.store.settings();
      if (retentionDays === null) return;
      const cutoff = new Date(this.clock().getTime() - retentionDays * 86_400_000);
      await this.store.tables.prints.delete({ endedAt: { lt: cutoff } });
    } catch (error) {
      this.context.logger.warn?.(`Removing old prints failed: ${error instanceof Error ? error.message : error}`);
    }
  }
}
