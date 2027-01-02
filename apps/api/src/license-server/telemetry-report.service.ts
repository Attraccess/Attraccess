import { existsSync } from 'node:fs';
import { Inject, Injectable } from '@nestjs/common';
import {
  LICENSE_SERVER_PROTOCOL_VERSION,
  telemetryReportSchema,
  type TelemetryReport,
} from '@attraccess/license-server-protocol';
import { resolveAppVersion } from '../config/app.config';
import { effectiveLimit, LicenseService } from '../license/license.service';
import { PluginService } from '../plugin-system/plugin.service';
import { SettingsService } from '../settings/settings.service';
import { TELEMETRY_STORE, type TelemetryStore } from './telemetry-store.port';

const DAY_MS = 24 * 60 * 60 * 1000;

export const utcDay = (date: Date): string => date.toISOString().slice(0, 10);

/** The UTC day before the one `now` is in: the last complete day, which a report sent during `now`'s day is about. */
export function reportDay(now: Date): string {
  return utcDay(new Date(Date.parse(`${utcDay(now)}T00:00:00.000Z`) - DAY_MS));
}

/** `null`: unlimited (see {@link effectiveLimit}). */
const limitOf = (limit: number | undefined): number | null => {
  const effective = effectiveLimit(limit);
  return Number.isFinite(effective) ? effective : null;
};

/** Builds the daily telemetry report: counts, totals and install facts. Never an email, a name or an id. */
@Injectable()
export class TelemetryReportService {
  constructor(
    @Inject(TELEMETRY_STORE) private readonly store: TelemetryStore,
    private readonly licenseService: LicenseService,
    private readonly settings: SettingsService,
  ) {}

  /** The report sent during `now`'s UTC day: its activity totals are those of the previous UTC day. */
  async build(now: Date = new Date()): Promise<TelemetryReport> {
    const today = new Date(`${utcDay(now)}T00:00:00.000Z`);
    const yesterday = new Date(today.getTime() - DAY_MS);
    const [facts, license, language] = await Promise.all([
      this.store.readFacts(yesterday, today),
      // The granted modules, not the switches: the license server protocol is about the license.
      this.licenseService.getGrantedLicenseData(),
      this.settings.getDefaultLanguage(),
    ]);
    return telemetryReportSchema.parse({
      protocolVersion: LICENSE_SERVER_PROTOCOL_VERSION,
      day: utcDay(yesterday),
      install: {
        attraccessVersion: resolveAppVersion(),
        method: installMethod(),
        nodeVersion: process.versions.node,
        uptimeSeconds: Math.round(process.uptime()),
        language: language || 'en',
      },
      size: {
        users: facts.users,
        resources: facts.resources,
        readers: facts.readers,
        groups: facts.groups,
        plugins: PluginService.getPlugins().map((manifest) => ({
          name: manifest.name,
          version: String(manifest.version ?? 'unknown'),
        })),
      },
      activity: {
        usageSessions: facts.usageSessions,
        usageMinutes: facts.usageMinutes,
        cardSignIns: facts.cardSignIns,
        activeUsers: facts.activeUsers,
      },
      license: {
        state: !license.valid ? 'none' : license.isNonProfit ? 'non-profit' : 'commercial',
        modules: license.valid ? license.modules : [],
        usage: {
          users: { count: facts.users, limit: license.valid ? limitOf(license.usageLimits.users) : null },
          resources: { count: facts.resources, limit: license.valid ? limitOf(license.usageLimits.resources) : null },
        },
      },
    });
  }
}

export function installMethod(env: NodeJS.ProcessEnv = process.env, inContainer = existsSync('/.dockerenv')) {
  if (env.BALENA_DEVICE_UUID) return 'balena' as const;
  return inContainer ? ('docker' as const) : ('other' as const);
}
