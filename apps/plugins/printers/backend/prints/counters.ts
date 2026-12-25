// The printer's counters as they may be told now.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterStore } from '../printers/store';
import type { Counters } from '../provider/readings';
import type { PrinterRow } from '../storage';

@Injectable()
export class PrinterCounters {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
  ) {}

  /**
   * The material counter is unknown while a print whose material nobody can say runs, and until the session it
   * belongs to has ended. The next person's session start is not held up.
   */
  async of(printer: PrinterRow): Promise<Counters> {
    const printHours = Math.round((printer.printSeconds / 3600) * 100) / 100;
    const materialGrams = (await this.unknownMaterial(printer)) ? null : printer.materialTotalMg / 1000;
    return { materialGrams, printHours };
  }

  private async unknownMaterial(printer: PrinterRow): Promise<boolean> {
    const unknown = await this.store.tables.prints.find({
      where: { printerId: printer.id, usedMg: null },
      orderBy: [{ field: 'id', direction: 'desc' }],
      limit: 20,
    });
    if (unknown.some((print) => print.openKey !== null)) return true;
    if (printer.resourceId === null || !unknown.some((print) => print.usageId !== null)) return false;
    const active = new Set(
      (await this.context.resourceAccess.getActiveSessions(printer.resourceId)).map((session) => session.usageId),
    );
    return unknown.some((print) => print.usageId !== null && active.has(print.usageId));
  }
}
