// Turns the stored prints into the events flows start from. Every API instance reads them from the same rows, whichever
// instance wrote them: the host starts flows on one instance only, and that need not be the one that recorded the print.
import type { DeviceEventOccurrence, PluginContext } from '@attraccess/plugins-backend-sdk';
import type { Clock } from '../constants';
import type { PrinterStore } from '../printers/store';
import type { PrintRow } from '../storage';

export interface PrintEvent {
  printerId: number;
  occurrence: DeviceEventOccurrence;
}

/** What was told of the newest print known. */
interface Told {
  printId: number;
  pauses: number;
  resumes: number;
  ended: boolean;
}

/** An event older than this is history: no flow should start from it. */
const NEWS_MS = 5 * 60_000;

const resumesOf = (row: PrintRow): number =>
  // Of a print that has ended nobody knows any more whether it went on after its last pause.
  row.pauses === 0 ? 0 : row.state === 'printing' ? row.pauses : row.pauses - 1;

const toldOf = (row: PrintRow | undefined): Told => ({
  printId: row?.id ?? 0,
  pauses: row?.pauses ?? 0,
  resumes: row ? resumesOf(row) : 0,
  ended: !row || row.endedAt !== null,
});

export class PrintEvents {
  private readonly told = new Map<number, Told>();
  private readonly listeners = new Set<(event: PrintEvent) => void>();

  constructor(
    private readonly context: PluginContext,
    private readonly store: PrinterStore,
    private readonly clock: Clock,
  ) {}

  subscribe(listener: (event: PrintEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Tells what happened since the last call. `quiet`: only takes note, for what happened while nobody watched. */
  async check(printerId: number, quiet = false): Promise<void> {
    const prints = this.store.tables.prints;
    const told = this.told.get(printerId);
    if (!told || quiet) {
      const [newest] = await prints.find({
        where: { printerId },
        orderBy: [{ field: 'id', direction: 'desc' }],
        limit: 1,
      });
      this.told.set(printerId, toldOf(newest));
      return;
    }
    const rows = await prints.find({
      where: { printerId, id: { gte: told.printId } },
      orderBy: [{ field: 'id', direction: 'asc' }],
      limit: 10,
    });
    let before = told;
    for (const row of rows) {
      if (row.id !== before.printId) {
        if (this.isNews(row.startedAt)) await this.emit(row, 'started', `print:${row.id}:started`);
        before = { printId: row.id, pauses: 0, resumes: 0, ended: false };
      }
      const now = toldOf(row);
      for (let pause = 1; pause <= now.pauses; pause++) {
        if (pause > before.pauses) await this.emit(row, 'paused', `print:${row.id}:paused:${pause}`);
        if (pause > before.resumes && pause <= now.resumes)
          await this.emit(row, 'resumed', `print:${row.id}:resumed:${pause}`);
      }
      const news = row.endedAt !== null && !before.ended && this.isNews(row.endedAt);
      if (news && row.result && row.result !== 'unknown')
        await this.emit(row, row.result, `print:${row.id}:${row.result}`);
      before = { ...now, resumes: Math.max(now.resumes, before.resumes) };
    }
    this.told.set(printerId, before);
  }

  private isNews(at: Date): boolean {
    return this.clock().getTime() - at.getTime() < NEWS_MS;
  }

  private async emit(row: PrintRow, event: string, id: string): Promise<void> {
    if (this.listeners.size === 0) return;
    const ended = row.endedAt ?? this.clock();
    const occurrence: DeviceEventOccurrence = {
      part: 'main',
      event,
      id,
      observedAt: this.clock().toISOString(),
      data: {
        file: row.fileName,
        durationMinutes: Math.round((ended.getTime() - row.startedAt.getTime()) / 60_000),
        grams: row.usedMg === null ? null : row.usedMg / 1000,
        user: await this.nameOf(row.userId),
        userId: row.userId,
        printId: row.id,
        resourceId: row.resourceId,
      },
    };
    for (const listener of this.listeners) listener({ printerId: row.printerId, occurrence });
  }

  private async nameOf(userId: number | null): Promise<string | null> {
    if (userId === null) return null;
    const names = await this.context.hostData.users.getDisplayNames([userId]).catch(() => null);
    return names?.get(userId) ?? null;
  }
}
