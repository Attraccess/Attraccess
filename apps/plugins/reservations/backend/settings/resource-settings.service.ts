import { type PluginContext, ResourceType } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PLUGIN_CONTEXT } from '../constants';
import { tablesOf } from '../storage';
import type { ResourceSettingsRow } from '../storage/resource-settings-table';
import { BookableHours, normalizeBookableHours } from '../time/bookable-hours';
import {
  ResourceSettings,
  ResourceSettingsValues,
  defaultSettings,
  finalizeSettings,
  mergeSettings,
  settingsValues,
  validateSettings,
} from './settings.model';
import { ReservationError } from '../reservations/errors';

function valuesOf(row: ResourceSettingsRow): ResourceSettingsValues {
  let bookableHours: BookableHours;
  try {
    bookableHours = normalizeBookableHours(JSON.parse(row.bookableHours || '{}') as BookableHours);
  } catch {
    bookableHours = {};
  }
  return {
    enabled: Boolean(row.enabled),
    approvalRequired: Boolean(row.approvalRequired),
    timeStepMinutes: row.timeStepMinutes,
    minDurationMinutes: row.minDurationMinutes,
    maxDurationMinutes: row.maxDurationMinutes,
    maxAdvanceDays: row.maxAdvanceDays,
    minLeadMinutes: row.minLeadMinutes,
    bufferBeforeMinutes: row.bufferBeforeMinutes,
    bufferAfterMinutes: row.bufferAfterMinutes,
    maxActiveBookingsPerUser: row.maxActiveBookingsPerUser,
    whoCanBook: row.whoCanBook,
    confirmWindowMinutes: row.confirmWindowMinutes,
    checkInEnabled: Boolean(row.checkInEnabled),
    checkInGraceMinutes: row.checkInGraceMinutes,
    earlyCheckInMinutes: row.earlyCheckInMinutes,
    handoverReminderMinutes: row.handoverReminderMinutes,
    bookableHours,
  };
}

/**
 * Per-resource settings with an in-process cache. The cache is warmed on boot with one load-all query
 * and kept current by `update()`; after warm-up `getCachedSettings` never touches the database, so the
 * pre-start hook can call it on every start. Single API instance assumed (cross-instance
 * invalidation: ATT-1146).
 */
@Injectable()
export class ResourceSettingsService implements OnModuleInit {
  private readonly logger = new Logger('ReservationsSettings');
  private readonly cache = new Map<number, ResourceSettings>();
  private warmed: Promise<void> | null = null;
  private warm = false;

  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  private get rows() {
    return tablesOf(this.context).resourceSettings;
  }

  async onModuleInit(): Promise<void> {
    await this.warmUp().catch((error) => this.logger.error(`settings cache warm-up failed: ${String(error)}`));
  }

  /** Loads every settings row into the cache (idempotent; concurrent calls share one load). */
  warmUp(): Promise<void> {
    // A failed load is not cached: the next caller (e.g. the pre-start hook) retries.
    this.warmed ??= this.loadAll().then(
      () => {
        this.warm = true;
      },
      (error) => {
        this.warmed = null;
        throw error;
      },
    );
    return this.warmed;
  }

  get isWarm(): boolean {
    return this.warm;
  }

  /** Resolves once the cache is warm. */
  whenReady(): Promise<void> {
    return this.warmUp();
  }

  private async loadAll(): Promise<void> {
    const rows = (await this.rows.find()) as ResourceSettingsRow[];
    const loaded = await Promise.all(rows.map((row) => this.effective(row.resourceId, valuesOf(row))));
    this.cache.clear();
    for (const settings of loaded) this.cache.set(settings.resourceId, settings);
  }

  /**
   * Synchronous, database-free accessor for the pre-start hook. Resources without a row (and every
   * resource before warm-up finished) report the defaults, i.e. `enabled: false`.
   */
  getCachedSettings(resourceId: number): ResourceSettings {
    return this.cache.get(resourceId) ?? defaultSettings(resourceId);
  }

  /** Ids of all resources with reservations enabled (from the cache). */
  getEnabledResourceIds(): number[] {
    return [...this.cache.values()].filter((settings) => settings.enabled).map((settings) => settings.resourceId);
  }

  /** Authoritative read from the database (defaults when no row exists). */
  async get(resourceId: number): Promise<ResourceSettings> {
    const settings = await this.effective(resourceId, await this.stored(resourceId));
    // The type of a resource can change; a booking or the settings page notices it here.
    const cached = this.cache.get(resourceId);
    if (cached && cached.isDoor !== settings.isDoor) this.cache.set(resourceId, settings);
    return settings;
  }

  private async stored(resourceId: number): Promise<ResourceSettingsValues> {
    const row = (await this.rows.get(resourceId)) as ResourceSettingsRow | null;
    return row ? valuesOf(row) : settingsValues(defaultSettings(resourceId));
  }

  /** What applies: opening a door is no session, so nobody could check in and every booking would be a no-show. */
  private async effective(resourceId: number, values: ResourceSettingsValues): Promise<ResourceSettings> {
    const isDoor = (await this.context.hostData.resources.get(resourceId))?.type === ResourceType.Door;
    return { resourceId, isDoor, ...values, checkInEnabled: values.checkInEnabled && !isDoor };
  }

  /** Validates, persists and refreshes the cache. Throws a 400 `INVALID_SETTINGS` on invalid input. */
  async update(
    resourceId: number,
    patch: Partial<ResourceSettingsValues>,
  ): Promise<{ before: ResourceSettings; after: ResourceSettings }> {
    const before = await this.get(resourceId);
    // Validate the raw input first: normalizing assumes a well-formed structure and would otherwise
    // crash on it (500) or silently drop unknown weekdays.
    const requested = mergeSettings(await this.stored(resourceId), patch);
    const errors = validateSettings(requested);
    if (errors.length > 0) {
      throw new ReservationError('INVALID_SETTINGS', 'Invalid reservation settings', { errors });
    }
    const merged = finalizeSettings(requested);
    await this.rows.upsert(
      { ...merged, resourceId, bookableHours: JSON.stringify(merged.bookableHours), updatedAt: new Date() },
      { conflictOn: ['resourceId'] },
    );
    const after = await this.effective(resourceId, merged);
    this.cache.set(resourceId, after);
    return { before, after };
  }

  /** Test/ops hook: drop a resource from the cache so the next read falls back to the defaults. */
  invalidate(resourceId: number): void {
    this.cache.delete(resourceId);
  }
}
