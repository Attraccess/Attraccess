import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LicenseServerClient } from './license-server.client';
import { isUnknownInstance } from './license-server-errors';
import { licenseServerSettings } from './license-server.config';
import { LicenseServerStateService, type LicenseServerCredentials } from './license-server-state.service';
import { reportDay, TelemetryReportService } from './telemetry-report.service';

/** Sends the telemetry report: at most one per UTC day, only while telemetry is on. Runs on the leader. */
@Injectable()
export class TelemetryReporter {
  private readonly logger = new Logger(TelemetryReporter.name);
  private lastFailure: string | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly client: LicenseServerClient,
    private readonly reports: TelemetryReportService,
    private readonly state: LicenseServerStateService,
  ) {}

  /**
   * Sends the report about the previous UTC day unless the server accepted it already. A failure is logged and retried
   * at the next call (the sync runs hourly); a 401 is thrown, because the instance has to register again.
   */
  async reportIfDue(credentials: LicenseServerCredentials, now: Date = new Date()): Promise<void> {
    const settings = licenseServerSettings(this.config);
    if (!settings.telemetryEnabled) return;
    const day = reportDay(now);
    if ((await this.state.getState()).lastTelemetryDay === day) return;
    try {
      const report = await this.reports.build(now);
      // `already-received` counts as success: the server has this day's report.
      await this.client.telemetry(settings.url, credentials, report);
      await this.state.patchState({ lastTelemetryDay: day });
      this.lastFailure = null;
    } catch (error) {
      if (isUnknownInstance(error)) throw error;
      const message = (error as Error)?.message ?? 'unknown error';
      (message === this.lastFailure ? this.logger.debug : this.logger.warn).call(
        this.logger,
        `Could not send the telemetry report (${message}); trying again later.`,
      );
      this.lastFailure = message;
    }
  }
}
