// Per-subsystem metrics toggle reader with synchronous cached access for hot paths
// FEATURE: Metrics — runtime control over per-subsystem timing instrumentation
import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { SettingsStoreService } from '../../settings/settings-store.service';
import {
  METRICS_KEYS,
  METRICS_PARENT,
  METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS,
  METRICS_TOGGLE_DEFAULTS,
  METRICS_TOGGLE_KEYS,
  MetricsSubsystem,
} from '../../settings/constants';

const REFRESH_INTERVAL_MS = 5000;

@Injectable()
export class MetricsToggleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsToggleService.name);
  private readonly cache = new Map<MetricsSubsystem, boolean>();
  private slowQueryThresholdSeconds: number = METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS;
  private refreshPromise: Promise<void> | null = null;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  /** The background refresh failed last time: warn once per outage, not every interval. */
  private failing = false;

  constructor(private readonly store: SettingsStoreService) {}

  async onModuleInit(): Promise<void> {
    // Awaited: settings that cannot be read at boot fail the startup.
    await this.refresh();
    this.refreshTimer = setInterval(() => void this.backgroundRefresh(), REFRESH_INTERVAL_MS);
    this.refreshTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  /** Keeps the cached values while the store cannot be read; says so once, and once more when it works again. */
  private async backgroundRefresh(): Promise<void> {
    try {
      await this.refresh();
      if (this.failing) this.logger.log('Refreshing the metrics settings works again');
      this.failing = false;
    } catch (error) {
      if (!this.failing) {
        this.logger.warn(
          `Could not refresh the metrics settings, keeping the last values: ${(error as Error).message}`,
        );
      }
      this.failing = true;
    }
  }

  isEnabledCached(subsystem: MetricsSubsystem): boolean {
    const cached = this.cache.get(subsystem);
    if (cached === undefined) {
      return METRICS_TOGGLE_DEFAULTS[subsystem];
    }
    return cached;
  }

  async isEnabled(subsystem: MetricsSubsystem): Promise<boolean> {
    await this.refresh();
    return this.isEnabledCached(subsystem);
  }

  refresh(): Promise<void> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }
    this.refreshPromise = this.runRefresh().finally(() => {
      this.refreshPromise = null;
    });
    return this.refreshPromise;
  }

  invalidate(): void {
    this.cache.clear();
    this.slowQueryThresholdSeconds = METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS;
  }

  getSlowQueryThresholdSecondsCached(): number {
    return this.slowQueryThresholdSeconds;
  }

  private async runRefresh(): Promise<void> {
    const subsystems = Object.keys(METRICS_TOGGLE_KEYS) as MetricsSubsystem[];
    const toggleReads = subsystems.map(async (subsystem) => {
      const raw = await this.store.getPlainSetting(METRICS_PARENT, METRICS_TOGGLE_KEYS[subsystem]);
      const value = raw === null || raw === undefined ? METRICS_TOGGLE_DEFAULTS[subsystem] : raw === 'true';
      this.cache.set(subsystem, value);
    });
    const thresholdRead = this.store
      .getPlainSetting(METRICS_PARENT, METRICS_KEYS.slowQueryThresholdSeconds)
      .then((raw) => {
        this.slowQueryThresholdSeconds = parseSlowQueryThreshold(raw);
      });
    await Promise.all([...toggleReads, thresholdRead]);
  }
}

function parseSlowQueryThreshold(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw === '') return METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS;
  return parsed;
}
