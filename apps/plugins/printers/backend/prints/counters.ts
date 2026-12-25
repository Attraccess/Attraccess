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
   * The material counter is unknown from the start of a print whose material nobody can say until the session it
   * belongs to has ended. Such a print of nobody, or of an ended session, holds up no session start.
   */
  async of(printer: PrinterRow): Promise<Counters> {
    const printHours = Math.round((printer.printSeconds / 3600) * 100) / 100;
    const materialGrams = (await this.unknownMaterial(printer)) ? null : printer.materialTotalMg / 1000;
    return { materialGrams, printHours };
  }

  private async unknownMaterial(printer: PrinterRow): Promise<boolean> {
    if (printer.resourceId === null) return false;
    const sessions = await this.context.resourceAccess.getActiveSessions(printer.resourceId);
    if (sessions.length === 0) return false;
    const usageId = { in: sessions.map((session) => session.usageId) };
    return (await this.store.tables.prints.count({ printerId: printer.id, usedMg: null, usageId })) > 0;
  }
}
