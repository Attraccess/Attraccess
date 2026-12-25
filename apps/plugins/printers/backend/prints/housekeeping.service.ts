// Removes what nobody needs any more: prints older than the settings say, and files without an owner or a record.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterFiles } from '../files/file.service';
import { PrinterStore } from '../printers/store';

const EVERY_MS = 6 * 3_600_000;

@Injectable()
export class PrinterHousekeeping implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    this.timer.unref();
    void this.run();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    await this.attempt('Removing old prints', () => this.removeOldPrints());
    await this.attempt('Removing files that belong to nobody', () => this.files.removeOrphans());
  }

  private async attempt(what: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.context.logger.warn?.(`${what} failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  private async removeOldPrints(): Promise<void> {
    const { retentionDays } = await this.store.settings();
    if (retentionDays === null) return;
    const cutoff = new Date(this.clock().getTime() - retentionDays * 86_400_000);
    await this.store.tables.prints.delete({ endedAt: { lt: cutoff } });
  }
}
