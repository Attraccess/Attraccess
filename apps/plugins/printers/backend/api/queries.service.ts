// Reads for the pages: which printers a person sees, and the history of prints.
import { Inject, Injectable } from '@nestjs/common';
import { type AuthenticatedUser, type PluginContext, type PluginStorageWhere } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterAccess } from '../control/access.service';
import { PrinterControl } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PrintResult, PrinterRow, PrintRow } from '../storage';
import { machineView } from './views';

export const PRINT_SORT_FIELDS = ['startedAt', 'fileName', 'result', 'usedMg', 'printingSeconds', 'person'] as const;
export type PrintSortField = (typeof PRINT_SORT_FIELDS)[number];
/** Columns that can be empty: empty values come last in both directions, over all pages. */
const NULLABLE: readonly PrintSortField[] = ['result', 'usedMg'];
const BATCH = 5000;
export const PRINT_RESULTS: readonly PrintResult[] = ['finished', 'cancelled', 'failed', 'unknown'];

export interface PrintQuery {
  page: number;
  limit: number;
  sortBy: PrintSortField;
  sortDirection: 'asc' | 'desc';
  search: string;
  result: PrintResult | null;
  userId: number | 'none' | null;
}

@Injectable()
export class PrinterQueries {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterAccess) private readonly access: PrinterAccess,
    @Inject(PrinterControl) private readonly control: PrinterControl,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  /** The printer, when the person may see it; a printer of an invisible machine does not exist for them. */
  async visible(user: AuthenticatedUser, printerId: number): Promise<PrinterRow> {
    const printer = await this.store.get(printerId);
    if (!printer) throw new PrinterFailure('no_printer');
    if (await this.access.isManager(user, printer.resourceId)) return printer;
    if (printer.resourceId === null || !(await this.context.resourceAccess.canSee(user, printer.resourceId)))
      throw new PrinterFailure('no_printer');
    return printer;
  }

  async managed(user: AuthenticatedUser, printerId: number): Promise<PrinterRow> {
    const printer = await this.store.get(printerId);
    if (!printer || !(await this.access.isManager(user, printer.resourceId))) throw new PrinterFailure('no_printer');
    return printer;
  }

  async view(user: AuthenticatedUser, printer: PrinterRow) {
    const open = await this.control.openPrint(printer.id);
    const rights = await this.control.rightsOf(user, printer);
    return machineView(printer, this.connections.snapshot(printer.id), rights, open, this.clock());
  }

  async ofResource(user: AuthenticatedUser, resourceId: number) {
    const printer = await this.store.byResource(resourceId);
    return printer ? this.view(user, printer) : null;
  }

  /** State, progress and time left of the printers on the machines the person may see. */
  async overview(user: AuthenticatedUser, resourceIds?: number[]) {
    const printers = (await this.store.list()).filter(
      (printer): printer is PrinterRow & { resourceId: number } =>
        printer.resourceId !== null && (!resourceIds || resourceIds.includes(printer.resourceId)),
    );
    const visible = new Set(
      await this.context.resourceAccess.filterVisible(
        user,
        printers.map((printer) => printer.resourceId),
      ),
    );
    const shown = printers.filter((printer) => visible.has(printer.resourceId));
    const names = await this.context.hostData.resources.getNames(shown.map((printer) => printer.resourceId));
    return shown.map((printer) => {
      const snapshot = this.connections.snapshot(printer.id);
      return {
        printerId: printer.id,
        resourceId: printer.resourceId,
        resourceName: names.get(printer.resourceId) ?? printer.name,
        name: printer.name,
        online: snapshot.online,
        state: snapshot.state,
        progress: snapshot.online ? snapshot.progress : null,
        remainingSeconds: snapshot.online ? snapshot.remainingSeconds : null,
      };
    });
  }

  private where(printerId: number, query: PrintQuery): PluginStorageWhere<PrintRow> {
    const and: PluginStorageWhere<PrintRow>[] = [{ printerId }];
    if (query.result) and.push({ result: query.result });
    if (query.userId !== null) and.push({ userId: query.userId === 'none' ? null : query.userId });
    return { and };
  }

  async prints(user: AuthenticatedUser, printer: PrinterRow, query: PrintQuery) {
    // Who may not know the people must not find out by asking for the prints of each.
    const person = typeof query.userId === 'number' && !(await this.seesPeople(user, printer)) ? null : query.userId;
    const where = this.where(printer.id, { ...query, userId: person });
    const { sortBy, sortDirection: direction } = query;
    const search = query.search.toLowerCase();
    const offset = (query.page - 1) * query.limit;
    let rows: PrintRow[];
    let total: number;
    if (search || sortBy === 'person') {
      // The store compares names exactly and knows no people: such a search or order goes through the rows.
      let matching =
        sortBy === 'person'
          ? await this.byPerson(user, printer, await this.every(where, 'startedAt', 'desc'), direction)
          : await this.every(where, sortBy, direction);
      if (search) matching = matching.filter((row) => row.fileName.toLowerCase().includes(search));
      if (NULLABLE.includes(sortBy))
        matching = [
          ...matching.filter((row) => row[sortBy as keyof PrintRow] !== null),
          ...matching.filter((row) => row[sortBy as keyof PrintRow] === null),
        ];
      total = matching.length;
      rows = matching.slice(offset, offset + query.limit);
    } else {
      total = await this.store.tables.prints.count(where);
      rows = NULLABLE.includes(sortBy)
        ? await this.emptyLast(where, sortBy as keyof PrintRow, direction, offset, query.limit)
        : await this.store.tables.prints.find({
            where,
            orderBy: [{ field: sortBy, direction }],
            limit: query.limit,
            offset,
          });
    }
    return { total, items: await this.describePrints(user, printer, rows) };
  }

  private async every(where: PluginStorageWhere<PrintRow>, field: keyof PrintRow, direction: 'asc' | 'desc') {
    const all: PrintRow[] = [];
    let batch: PrintRow[];
    do {
      batch = await this.store.tables.prints.find({
        where,
        orderBy: [{ field, direction }],
        limit: BATCH,
        offset: all.length,
      });
      all.push(...batch);
    } while (batch.length === BATCH);
    return all;
  }

  /** One page of the rows with a value, in order, followed by the ones without. */
  private async emptyLast(
    where: PluginStorageWhere<PrintRow>,
    field: keyof PrintRow,
    direction: 'asc' | 'desc',
    offset: number,
    limit: number,
  ): Promise<PrintRow[]> {
    const filled: PluginStorageWhere<PrintRow> = { and: [where, { [field]: { isNull: false } }] };
    const count = await this.store.tables.prints.count(filled);
    const rows =
      offset < count
        ? await this.store.tables.prints.find({ where: filled, orderBy: [{ field, direction }], limit, offset })
        : [];
    if (rows.length === limit) return rows;
    const empty = await this.store.tables.prints.find({
      where: { and: [where, { [field]: null }] },
      orderBy: [{ field: 'id', direction }],
      limit: limit - rows.length,
      offset: Math.max(0, offset - count),
    });
    return [...rows, ...empty];
  }

  /** By the name shown; prints without one (no person, or not to be seen by this reader) come last. */
  private async byPerson(user: AuthenticatedUser, printer: PrinterRow, rows: PrintRow[], direction: 'asc' | 'desc') {
    const names = await this.namesFor(
      user,
      printer,
      rows.flatMap((row) => row.userId ?? []),
    );
    const nameOf = (row: PrintRow) => (row.userId === null ? null : (names.get(row.userId) ?? null));
    const sign = direction === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const [first, second] = [nameOf(a), nameOf(b)];
      if (first === null || second === null) return Number(first === null) - Number(second === null);
      return sign * first.localeCompare(second);
    });
  }

  /** Whether the reader may know who uses the machine. */
  private async seesPeople(user: AuthenticatedUser, printer: PrinterRow): Promise<boolean> {
    return printer.resourceId === null || this.context.resourceAccess.canSeeUsageAttribution(user, printer.resourceId);
  }

  /** The names of these people, as far as the reader may know who uses the machine. */
  async namesFor(user: AuthenticatedUser, printer: PrinterRow, ids: number[]): Promise<Map<number, string>> {
    if (!(await this.seesPeople(user, printer))) return new Map();
    return this.context.hostData.users.getDisplayNames([...new Set(ids)]);
  }

  private async describePrints(user: AuthenticatedUser, printer: PrinterRow, rows: PrintRow[]) {
    const names = await this.namesFor(
      user,
      printer,
      rows.flatMap((row) => row.userId ?? []),
    );
    return rows.map((row) => ({
      id: row.id,
      fileName: row.fileName,
      userName: row.userId === null ? null : (names.get(row.userId) ?? null),
      hasUser: row.userId !== null,
      hasSession: row.usageId !== null,
      result: row.result,
      /** What the printer does with it now; null once the print has ended. */
      state: row.result === null ? row.state : null,
      progress: row.progress,
      startedAt: row.startedAt.toISOString(),
      endedAt: row.endedAt?.toISOString() ?? null,
      // The time printed, which is what the column sorts by: pauses do not count.
      durationSeconds: row.printingSeconds,
      grams: row.usedMg === null ? null : row.usedMg / 1000,
      measured: row.measured,
    }));
  }

  /** The people who appear in the history, for the filter; nobody for readers who may not know them. */
  async printUsers(user: AuthenticatedUser, printer: PrinterRow): Promise<{ id: number; name: string }[]> {
    const rows = await this.store.tables.prints.find({
      where: { printerId: printer.id, userId: { isNull: false } },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 1000,
    });
    const names = await this.namesFor(
      user,
      printer,
      rows.flatMap((row) => row.userId ?? []),
    );
    return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }
}
