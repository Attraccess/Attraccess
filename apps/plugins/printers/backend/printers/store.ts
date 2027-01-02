// Printers and settings in the plugin's storage. Secrets are stored encrypted and leave this class only as a
// `DriverConfig` for a connection.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext, PluginStorageCallOptions } from '@attraccess/plugins-backend-sdk';
import { DEFAULT_MAX_UPLOAD_MB, DEFAULT_RETENTION_DAYS, PLUGIN_CONTEXT } from '../constants';
import type { DriverConfig } from '../drivers/contract';
import { printersStorage, type PrinterRow, type SettingsRow } from '../storage';

export type PluginSettings = Omit<SettingsRow, 'id'>;

@Injectable()
export class PrinterStore {
  private tablesCache: ReturnType<PluginContext['storage']['open']> | null = null;
  private readonly listeners = new Set<(printerId: number) => void>();

  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  get tables() {
    return (this.tablesCache ??= this.context.storage.open(printersStorage)) as ReturnType<
      typeof this.context.storage.open<(typeof printersStorage)['tables']>
    >;
  }

  list(): Promise<PrinterRow[]> {
    return this.tables.printers.find({ orderBy: [{ field: 'name' }] });
  }

  get(id: number, options?: PluginStorageCallOptions): Promise<PrinterRow | null> {
    return this.tables.printers.get(id, options);
  }

  byResource(resourceId: number): Promise<PrinterRow | null> {
    return this.tables.printers.findOne({ where: { resourceId } });
  }

  /** Called after a printer was added, changed or deleted. */
  onChange(listener: (printerId: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  changed(printerId: number): void {
    for (const listener of this.listeners) listener(printerId);
  }

  encryptSecrets(secrets: Record<string, string>): string {
    return this.context.secrets.encrypt(JSON.stringify(secrets));
  }

  secretsOf(row: Pick<PrinterRow, 'secrets'>): Record<string, string> {
    try {
      return JSON.parse(this.context.secrets.decrypt(row.secrets)) as Record<string, string>;
    } catch {
      // A changed encryption key: the printer then refuses the empty credentials and says so.
      return {};
    }
  }

  configOf(row: PrinterRow): DriverConfig {
    return {
      host: row.host,
      port: row.port,
      options: (row.options ?? {}) as Record<string, string>,
      secrets: this.secretsOf(row),
      pinnedCertificate: row.pinnedCertificate,
    };
  }

  async settings(options?: PluginStorageCallOptions): Promise<PluginSettings> {
    const row = await this.tables.settings.get(1, options);
    return row
      ? { retentionDays: row.retentionDays, maxUploadMb: row.maxUploadMb }
      : { retentionDays: DEFAULT_RETENTION_DAYS, maxUploadMb: DEFAULT_MAX_UPLOAD_MB };
  }

  async saveSettings(settings: PluginSettings): Promise<void> {
    await this.tables.settings.upsert({ id: 1, ...settings }, { conflictOn: ['id'] });
  }
}
