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
  type PluginContext,
  type SystemEventSubscription,
} from '@attraccess/plugins-backend-sdk';
import { PENDING_START_MS, PLUGIN_CONTEXT, PRINTERS_CLOCK, SESSION_GRACE_MS, type Clock } from '../constants';
import { isActive, type PrinterFault, type PrinterSnapshot } from '../drivers/contract';
import { baseName } from '../drivers/shared/values';
import { PrinterNotifier } from '../notifications/notifier';
import { PrinterConnections, type SnapshotChange } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PendingStart, PrinterRow, PrintResult, PrintRow } from '../storage';
import { resultOf, sameFile, sameJob, usedMaterial, weightMg } from './material';
import { messageOf } from './message';
import { PrintEvents, type PrintEvent } from './print-events';
import { printedSince, progressPatch, startProgressOf, TICK_MS } from './progress';
import { SessionPolicy } from './session-policy';

/** So long after another instance opened or closed a print, what this one hears may still be older. */
const LAG_MS = 60_000;
/** A state that has stood this long is stored even if nobody noticed the change. */
const SETTLED_MS = 60_000;
/** A pause belongs to a fault that appeared at most this long before. */
const FAULT_MS = 60_000;
/** Some printers tell the reason of a pause a moment after the pause. */
const LATE_REASON_MS = 10_000;
const METADATA_TRIES = 4;
/** Attempts to write a print that another instance writes to at the same time. */
const WRITE_TRIES = 5;

/** What this instance remembers of a printer between two reports. */
interface Watched {
  /** The print this instance last saw running, until it sees the printer at rest. */
  printId: number | null;
  /** Heard at all since this process started. */
  heard: boolean;
  /** Since when there is contact without a break; null while there is none. */
  contactSince: number | null;
  stateSince: number;
  /** Fault codes and when they appeared; 0 for those that stood already. */
  faults: Map<string, number>;
  metadata: { printId: number; tries: number; running: boolean } | null;
  /** A pause this instance stored without knowing a reason. */
  unexplained: { printId: number; at: number } | null;
}

interface Change {
  first: boolean;
  /** Only takes note of the prints: they were there before this process. */
  quiet: boolean;
  /** This report brought a new state: only then does it change the state of the record. */
  state: boolean;
  tick: boolean;
}

type PrintPatch = Partial<Omit<PrintRow, 'id'>>;

@Injectable()
export class PrintRecorder implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private readonly queues = new Map<number, Promise<void>>();
  private readonly watched = new Map<number, Watched>();
  private readonly changeListeners = new Set<(printerId: number) => void>();
  private readonly subscriptions: SystemEventSubscription[] = [];
  private readonly events: PrintEvents;
  private readonly policy: SessionPolicy;
  private stopConnections: (() => void) | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterNotifier) private readonly notifier: PrinterNotifier,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {
    this.events = new PrintEvents(context, store, clock);
    this.policy = new SessionPolicy(context, store, connections, notifier, clock, (id, work) => this.queue(id, work));
  }

  onModuleInit(): void {
    this.stopConnections = this.connections.subscribe((change) => this.handle(change));
    this.subscriptions.push(
      this.context.onEvent(SystemEvent.RESOURCE_USAGE_SESSION_STARTED, (event) => this.sessionStarted(event)),
      this.context.onEvent(SystemEvent.RESOURCE_USAGE_SESSION_TAKEN_OVER, (event) => this.sessionStarted(event)),
      this.context.onEvent(SystemEvent.RESOURCE_USAGE_SESSION_ENDED, async ({ resourceId }) => {
        const printer = await this.printerOf(resourceId);
        if (printer) this.changed(printer.id);
      }),
    );
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.stopConnections?.();
    for (const subscription of this.subscriptions.splice(0)) subscription.off();
    if (this.timer) clearInterval(this.timer);
    this.policy.stop();
    this.changeListeners.clear();
  }

  onEvent(listener: (event: PrintEvent) => void): () => void {
    return this.events.subscribe(listener);
  }

  /** A counter or print row of this printer changed. */
  onChange(listener: (printerId: number) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private changed(printerId: number): void {
    for (const listener of this.changeListeners) listener(printerId);
  }

  /** Waits until everything the printer has said so far is stored. */
  idle(printerId: number): Promise<void> {
    this.connections.flush(printerId);
    return this.queues.get(printerId) ?? Promise.resolve();
  }

  private queue(printerId: number, work: () => Promise<void>): void {
    const next = (this.queues.get(printerId) ?? Promise.resolve())
      .then(work)
      .catch((error) => this.warn(`Recording of printer ${printerId} failed`, error));
    this.queues.set(printerId, next);
  }

  private warn(what: string, error: unknown): void {
    this.context.logger.warn?.(`${what}: ${error instanceof Error ? error.message : error}`);
  }

  private watch(printerId: number): Watched {
    let watched = this.watched.get(printerId);
    if (!watched) {
      const nothing = { printId: null, heard: false, contactSince: null, stateSince: 0, metadata: null };
      this.watched.set(printerId, (watched = { ...nothing, faults: new Map(), unexplained: null }));
    }
    return watched;
  }

  handle({ printerId, previous, snapshot, first }: SnapshotChange): void {
    const watched = this.watch(printerId);
    const now = this.clock().getTime();
    const state = first || previous.state !== snapshot.state;
    if (state) watched.stateSince = now;
    if (!snapshot.online) watched.contactSince = null;
    else if (first || !previous.online) watched.contactSince = now;
    const quiet = first && !watched.heard;
    watched.heard ||= snapshot.online;
    const known = new Set(previous.faults.map(({ code }) => code));
    const reason = snapshot.state === 'paused' && snapshot.faults.some(({ code }) => !known.has(code));
    if (snapshot.online)
      watched.faults = new Map(
        snapshot.faults.map(({ code }) => [code, watched.faults.get(code) ?? (first ? 0 : now)] as const),
      );
    if (
      !state &&
      !reason &&
      previous.online === snapshot.online &&
      previous.progress === snapshot.progress &&
      previous.job?.fileName === snapshot.job?.fileName &&
      previous.job?.id === snapshot.job?.id &&
      Math.floor(previous.measuredGrams ?? -1) === Math.floor(snapshot.measuredGrams ?? -1)
    )
      return;
    this.queue(printerId, () => this.apply(printerId, snapshot, { first, quiet, state, tick: false }));
  }

  /** Counts the time printed, and catches up with what this or another instance missed. */
  async tick(): Promise<void> {
    try {
      const now = this.clock().getTime();
      const ids = new Set((await this.store.list()).map((printer) => printer.id));
      for (const id of [...this.watched.keys()]) if (!ids.has(id)) this.watched.delete(id);
      for (const id of ids) {
        const state = now - this.watch(id).stateSince >= SETTLED_MS;
        const change = { first: false, quiet: false, state, tick: true };
        this.queue(id, () => this.apply(id, this.connections.snapshot(id), change));
      }
    } catch (error) {
      this.warn('Printers could not be read', error);
    }
  }

  private openPrint(printerId: number): Promise<PrintRow | null> {
    return this.store.tables.prints.findOne({ where: { openKey: String(printerId) } });
  }

  private async apply(printerId: number, snapshot: PrinterSnapshot, change: Change): Promise<void> {
    if (snapshot.online && snapshot.state !== null) {
      const printer = await this.store.get(printerId);
      if (!printer) return;
      if (!isActive(snapshot.state)) await this.atRest(printer, snapshot, change);
      else if (snapshot.job) await this.running(printer, snapshot, change);
    }
    await this.events.check(printerId, change.quiet);
  }

  /** Another instance opened this print a moment ago, and what this one hears is about the time before. */
  private lags(open: PrintRow, { first }: Change): boolean {
    const known = this.watch(open.printerId).printId === open.id;
    return !known && !first && this.clock().getTime() - open.startedAt.getTime() < LAG_MS;
  }

  private async running(printer: PrinterRow, snapshot: PrinterSnapshot, change: Change): Promise<void> {
    const watched = this.watch(printer.id);
    let open = await this.openPrint(printer.id);
    const same = open !== null && sameJob(open, snapshot);
    // Also about the same file: then this instance has not seen yet that the print before has ended.
    if (open && (!same || watched.printId !== null) && this.lags(open, change)) return;
    if (open && !same) {
      await this.close(printer, open, snapshot, 'unknown');
      watched.printId = null;
      open = null;
    }
    open ??= await this.create(printer, snapshot, change.first);
    if (!open) return;
    watched.printId = open.id;
    await this.update(printer, open, snapshot, change);
    if (open.fileMg === null && snapshot.job) this.learnMetadata(printer.id, open.id, snapshot.job, change.tick);
  }

  private async atRest(printer: PrinterRow, snapshot: PrinterSnapshot, change: Change): Promise<void> {
    const open = await this.openPrint(printer.id);
    const lags = open !== null && this.lags(open, change);
    this.watch(printer.id).printId = null;
    if (!open || lags) return;
    const same = sameJob(open, snapshot);
    const result = same ? resultOf(snapshot, Math.max(open.progress, snapshot.progress ?? 0)) : 'unknown';
    await this.close(printer, open, snapshot, result);
  }

  /** The person and session of a new print: a start through Attraccess, else the only session on the machine. */
  private async attribute(printer: PrinterRow, fileName: string) {
    const pending = printer.pendingStart as PendingStart | null;
    const sessions = printer.resourceId ? await this.context.resourceAccess.getActiveSessions(printer.resourceId) : [];
    // The printer may have stored the file under another name.
    const names = pending ? [pending.fileName, ...(pending.path ? [baseName(pending.path)] : [])] : [];
    if (
      pending &&
      names.some((name) => sameFile(name, fileName)) &&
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

  private async create(printer: PrinterRow, snapshot: PrinterSnapshot, first: boolean): Promise<PrintRow | null> {
    const { job, state } = snapshot;
    if (!job || !state) return null;
    const [last] = await this.store.tables.prints.find({
      where: { printerId: printer.id },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 1,
    });
    // Another instance has just closed this print, and this one has not seen its end yet.
    if (
      last?.endedAt &&
      (first || this.watch(printer.id).printId === last.id) &&
      this.clock().getTime() - last.endedAt.getTime() < LAG_MS &&
      sameJob({ ...last, progress: 0 }, snapshot)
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
    if (who.fromAttraccess)
      await this.store.tables.printers.update(
        { id: printer.id, startToken: printer.startToken },
        { startToken: null, pendingStart: null },
      );
    this.changed(printer.id);
    return row;
  }

  /** Asks the printer about the file, without holding up the recording. A file still on its way is asked for again. */
  private learnMetadata(
    printerId: number,
    printId: number,
    job: NonNullable<PrinterSnapshot['job']>,
    again: boolean,
  ): void {
    const watched = this.watch(printerId);
    if (watched.metadata?.printId !== printId) watched.metadata = { printId, tries: 0, running: false };
    else if (!again) return;
    const asked = watched.metadata;
    const connection = this.connections.connection(printerId);
    if (asked.running || asked.tries >= METADATA_TRIES || !connection) return;
    asked.running = true;
    asked.tries += 1;
    void connection
      .jobMetadata(job)
      .catch(() => null)
      .then((metadata) => {
        asked.running = false;
        const fileMg = weightMg(metadata?.grams);
        if (fileMg !== null) this.queue(printerId, () => this.weighed(printerId, printId, fileMg));
      });
  }

  private async weighed(printerId: number, printId: number, fileMg: number): Promise<void> {
    if (!(await this.store.tables.prints.update({ id: printId, fileMg: null }, { fileMg }))) return;
    const printer = await this.store.get(printerId);
    const row = await this.store.tables.prints.get(printId);
    if (!printer || !row || row.measured) return;
    // Also for a print that has ended before the weight of its file was known.
    const { usedMg } = usedMaterial(row, null, row.progress);
    if (usedMg !== null && (await this.write(printer.id, row, { usedMg }, 0))) this.changed(printer.id);
  }

  /**
   * Changes a print and adds what it printed and used to the counters of the printer, which only grow. Null when the
   * record is no longer as `print` says: then another instance has written what it saw.
   */
  private write(printerId: number, print: PrintRow, patch: PrintPatch, seconds: number): Promise<PrintRow | null> {
    const usedMg = patch.usedMg ?? null;
    const usedNow = usedMg === null ? 0 : Math.max(0, usedMg - print.countedMg);
    const next = { ...patch, countedMg: print.countedMg + usedNow };
    const { id, openKey, state, countedUntil, countedMg } = print;
    return this.context.persistence.transaction(async (scope) => {
      const where = { id, openKey, state, countedUntil, countedMg };
      if (!(await this.store.tables.prints.update(where, next, { scope }))) return null;
      if (seconds > 0 || usedNow > 0)
        await this.store.tables.printers.update(
          { id: printerId },
          { printSeconds: increment(seconds), materialTotalMg: increment(usedNow) },
          { scope },
        );
      return { ...print, ...next };
    });
  }

  /** Since when this instance has contact with a printer that is online. */
  private contactSince(printerId: number): Date {
    return new Date(this.watch(printerId).contactSince ?? this.clock().getTime());
  }

  private async update(printer: PrinterRow, print: PrintRow, snapshot: PrinterSnapshot, change: Change): Promise<void> {
    let open: PrintRow | null = print;
    for (let attempt = 0; attempt < WRITE_TRIES; attempt++) {
      if (open.state !== snapshot.state && !change.state) break;
      const next = progressPatch(open, snapshot, this.clock(), this.contactSince(printer.id));
      if (!next) break;
      const row = await this.write(printer.id, open, next.patch, next.seconds);
      if (row) {
        if (next.paused) this.watch(printer.id).unexplained = { printId: row.id, at: this.clock().getTime() };
        this.changed(printer.id);
        open = row;
        break;
      }
      open = await this.openPrint(printer.id);
      if (open?.id !== print.id) return;
    }
    if (snapshot.state === 'paused') await this.tellPause(printer, open, snapshot);
    this.policy.arm(printer, open);
  }

  /** Somebody who pauses a print needs no message; a printer that stopped by itself does, once. */
  private async tellPause(printer: PrinterRow, row: PrintRow, snapshot: PrinterSnapshot): Promise<void> {
    const now = this.clock().getTime();
    const watched = this.watch(printer.id);
    const { faults, unexplained } = watched;
    if (unexplained?.printId !== row.id || now - unexplained.at > LATE_REASON_MS) return;
    const isNew = (fault: PrinterFault) => now - (faults.get(fault.code) ?? 0) <= FAULT_MS;
    const fault = snapshot.faults.find((item) => item.severity !== 'info' && isNew(item));
    if (!fault || row.userId === null) return;
    watched.unexplained = null;
    const message = messageOf(printer, row);
    const reason = { en: fault.text, de: fault.text };
    await this.notifier.problem(row.userId, { ...message, key: `${message.key}-paused-${row.pauses}` }, reason);
  }

  private async close(
    printer: PrinterRow,
    print: PrintRow,
    snapshot: PrinterSnapshot,
    result: PrintResult,
  ): Promise<void> {
    let open: PrintRow | null = print;
    for (let attempt = 0; attempt < WRITE_TRIES && open?.id === print.id; attempt++) {
      const now = this.clock();
      const same = sameJob(open, snapshot);
      const progress = result === 'finished' ? 100 : Math.max(open.progress, same ? (snapshot.progress ?? 0) : 0);
      const startProgress = same ? startProgressOf(open, snapshot, progress) : open.startProgress;
      const grams = same ? snapshot.measuredGrams : null;
      const { usedMg, measured } = usedMaterial({ ...open, startProgress }, grams, progress);
      const { seconds } = printedSince(open, now, this.contactSince(printer.id), false);
      const row = await this.write(
        printer.id,
        open,
        {
          openKey: null,
          result,
          state: result === 'unknown' ? open.state : result,
          progress,
          startProgress,
          endedAt: now,
          usedMg,
          measured,
          countedUntil: null,
          printingSeconds: open.printingSeconds + seconds,
        },
        seconds,
      );
      if (row) {
        this.policy.disarm(printer.id);
        await this.tellEnd(printer, row, snapshot);
        return this.changed(printer.id);
      }
      open = await this.openPrint(printer.id);
    }
  }

  private async tellEnd(printer: PrinterRow, row: PrintRow, snapshot: PrinterSnapshot): Promise<void> {
    if (row.userId === null || (row.result !== 'finished' && row.result !== 'failed')) return;
    const claimed = await this.store.tables.prints.update(
      { id: row.id, notifiedAt: null },
      { notifiedAt: this.clock() },
    );
    if (!claimed) return;
    if (row.result === 'finished') return this.notifier.finished(row.userId, messageOf(printer, row));
    const fault =
      snapshot.faults.find((item) => item.severity === 'serious') ??
      snapshot.faults.find((item) => item.severity === 'warning');
    await this.notifier.problem(row.userId, messageOf(printer, row), {
      en: fault?.text ?? 'the print failed',
      de: fault?.text ?? 'der Druck ist fehlgeschlagen',
    });
  }

  private async printerOf(resourceId: number): Promise<PrinterRow | null> {
    return this.store.byResource(resourceId).catch((error) => {
      this.warn('The printer of a resource could not be read', error);
      return null;
    });
  }

  private async sessionStarted(event: { resourceId: number; usageId: number; userId: number }): Promise<void> {
    const printer = await this.printerOf(event.resourceId);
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
        if (claimed) this.policy.disarm(printer.id);
      }
      this.changed(printer.id);
    });
  }
}
