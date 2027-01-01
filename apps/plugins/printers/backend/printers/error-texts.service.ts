// What Bambu Lab's error numbers mean, for people. Downloaded in the background while a Bambu printer is set up, kept in
// the plugin's storage and renewed weekly. Nothing waits for it: without a text, people see the number and a link.
import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { DeviceText, PluginContext } from '@attraccess/plugins-backend-sdk';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import {
  downloadErrorList,
  ERROR_LANGUAGES,
  readErrorList,
  type ErrorLanguage,
  type ErrorList,
} from '../drivers/bambu/error-list';
import { PrinterStore } from './store';

const HOUR = 3_600_000;
const RENEW_AFTER_MS = 7 * 24 * HOUR;
/** After a failure, and how long another API instance may take. */
const RETRY_AFTER_MS = 6 * HOUR;

@Injectable()
export class PrinterErrorTexts implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly lists: Partial<Record<ErrorLanguage, ErrorList>> = {};
  private timer: NodeJS.Timeout | null = null;
  private stopWatching: (() => void) | null = null;
  private work: Promise<void> | null = null;
  /** Replaced in tests. */
  download: (language: ErrorLanguage) => Promise<unknown> = downloadErrorList;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.renew(), HOUR);
    this.timer.unref();
    // The first Bambu printer may be added later.
    this.stopWatching = this.store.onChange(() => {
      if (!this.lists.en) void this.renew();
    });
    void this.renew();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.stopWatching?.();
  }

  readonly textOf = (code: string): DeviceText | null => {
    const [en, de] = [this.lists.en?.[code], this.lists.de?.[code]];
    const any = en ?? de;
    return any ? { en: en ?? any, de: de ?? any } : null;
  };

  /** Reads what is stored and downloads what is old. Never throws. */
  renew(): Promise<void> {
    return (this.work ??= this.renewAll().finally(() => (this.work = null)));
  }

  private async renewAll(): Promise<void> {
    try {
      if (!(await this.store.tables.printers.findOne({ where: { driver: 'bambu' } }))) return;
    } catch (error) {
      return this.quietly(error);
    }
    for (const language of ERROR_LANGUAGES) await this.renewOne(language).catch((error) => this.quietly(error));
  }

  private quietly(error: unknown): void {
    this.context.logger.debug?.(`Bambu's error texts: ${error instanceof Error ? error.message : error}`);
  }

  private async renewOne(language: ErrorLanguage): Promise<void> {
    const table = this.store.tables.errorTexts;
    const row = await table.get(language);
    if (row?.entries) this.lists[language] = row.entries as ErrorList;
    const now = this.clock().getTime();
    const age = (at: Date | null | undefined) => now - (at?.getTime() ?? 0);
    if (row && (age(row.fetchedAt) < RENEW_AFTER_MS || age(row.attemptedAt) < RETRY_AFTER_MS)) return;
    if (!(await this.claim(language, row?.claim))) return;
    const entries = readErrorList(await this.download(language), language);
    if (!entries) throw new Error(`the ${language} list cannot be read`);
    await table.update({ language }, { entries, fetchedAt: this.clock() });
    this.lists[language] = entries;
  }

  /** One API instance downloads. */
  private async claim(language: ErrorLanguage, seen: string | null | undefined): Promise<boolean> {
    const table = this.store.tables.errorTexts;
    const taken = { claim: randomUUID(), attemptedAt: this.clock() };
    if (seen !== undefined) return (await table.update({ language, claim: seen }, taken)) > 0;
    // Another instance may have been first: then its row is there already.
    return table.insert({ language, ...taken }).then(
      () => true,
      () => false,
    );
  }
}
