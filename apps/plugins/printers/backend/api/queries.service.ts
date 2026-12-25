// Reads for the pages: which printers a person sees, and the history of prints.
import { Inject, Injectable } from '@nestjs/common';
import { type AuthenticatedUser, type PluginContext, type PluginStorageWhere } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterAccess } from '../control/access.service';
import { PrinterControl } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { PrintResult, PrinterRow, PrintRow } from '../storage';
import { machineView } from './views';

export const PRINT_SORT_FIELDS = ['startedAt', 'fileName', 'result', 'usedMg', 'printingSeconds'] as const;
export type PrintSortField = (typeof PRINT_SORT_FIELDS)[number];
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
    return machineView(printer, this.connections.snapshot(printer.id), rights, open);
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
        progress: snapshot.progress,
        remainingSeconds: snapshot.remainingSeconds,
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
    const where = this.where(printer.id, query);
    const search = query.search.toLowerCase();
    let rows: PrintRow[];
    let total: number;
    if (search) {
      // The store compares names exactly; a search that ignores case and finds parts goes through the rows.
      const all = await this.store.tables.prints.find({
        where,
        orderBy: [{ field: query.sortBy, direction: query.sortDirection }],
        limit: 5000,
      });
      const matching = all.filter((row) => row.fileName.toLowerCase().includes(search));
      total = matching.length;
      rows = matching.slice((query.page - 1) * query.limit, query.page * query.limit);
    } else {
      total = await this.store.tables.prints.count(where);
      rows = await this.store.tables.prints.find({
        where,
        orderBy: [{ field: query.sortBy, direction: query.sortDirection }],
        limit: query.limit,
        offset: (query.page - 1) * query.limit,
      });
    }
    // Sort empty values last, whatever the direction.
    if (query.sortBy === 'result' || query.sortBy === 'usedMg')
      rows = [...rows.filter((row) => row[query.sortBy] !== null), ...rows.filter((row) => row[query.sortBy] === null)];
    return { total, items: await this.describePrints(user, printer, rows) };
  }

  private async describePrints(user: AuthenticatedUser, printer: PrinterRow, rows: PrintRow[]) {
    const attribution =
      printer.resourceId === null ||
      (await this.context.resourceAccess.canSeeUsageAttribution(user, printer.resourceId));
    const ids = rows.flatMap((row) => (row.userId === null ? [] : [row.userId]));
    const names = attribution ? await this.context.hostData.users.getDisplayNames(ids) : new Map<number, string>();
    return rows.map((row) => ({
      id: row.id,
      fileName: row.fileName,
      userName: row.userId === null ? null : (names.get(row.userId) ?? null),
      hasUser: row.userId !== null,
      hasSession: row.usageId !== null,
      result: row.result,
      progress: row.progress,
      startedAt: row.startedAt.toISOString(),
      endedAt: row.endedAt?.toISOString() ?? null,
      durationSeconds: Math.round(((row.endedAt ?? new Date()).getTime() - row.startedAt.getTime()) / 1000),
      grams: row.usedMg === null ? null : row.usedMg / 1000,
      measured: row.measured,
    }));
  }

  /** The people who appear in the history, for the filter. */
  async printUsers(printer: PrinterRow): Promise<{ id: number; name: string }[]> {
    const rows = await this.store.tables.prints.find({
      where: { printerId: printer.id, userId: { isNull: false } },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 1000,
    });
    const names = await this.context.hostData.users.getDisplayNames([
      ...new Set(rows.flatMap((row) => row.userId ?? [])),
    ]);
    return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }
}
