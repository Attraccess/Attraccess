import { ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import type { AuditTransaction } from './audit-persistence.port';
import { SettingsStoreService } from '../settings/settings-store.service';
import { AUDIT_DOMAIN_QUERY_PATTERN, CORE_AUDIT_DOMAINS } from './policies/domains';

const fields = {
  enabled: z.boolean(),
  /** Allowlist of core domains. Plugin-contributed domains are never stored here. */
  domains: z.array(z.enum(CORE_AUDIT_DOMAINS)).max(CORE_AUDIT_DOMAINS.length),
  /**
   * Blocklist of plugin-contributed domains an administrator turned off. A registered
   * plugin domain records while it is absent from this list, so plugin installs work
   * without seeding per-plugin defaults into core settings.
   */
  plugin_domains_disabled: z.array(z.string().regex(AUDIT_DOMAIN_QUERY_PATTERN)).max(64),
  retention_days: z.number().int().min(1).max(3650),
  /** Forbids photos after a wrong PIN for all iPads while false. Each iPad is asked on its own. */
  pin_photos_allowed: z.boolean(),
  /** The line about the photos below the PIN field of an iPad that takes them. */
  pin_photos_notice: z.boolean(),
};
export const auditSettingsUpdateSchema = z.object(fields).partial().strict();
export const auditSettingsSchema = z
  .object({
    enabled: fields.enabled.default(true),
    domains: fields.domains.default(['administration', 'attractap', 'identity', 'project', 'resource', 'sso']),
    plugin_domains_disabled: fields.plugin_domains_disabled.default([]),
    retention_days: fields.retention_days.default(90),
    pin_photos_allowed: fields.pin_photos_allowed.default(true),
    pin_photos_notice: fields.pin_photos_notice.default(true),
  })
  .strict();
/** The keys below the parent `audit` in the settings store. */
export const AUDIT_SETTING_KEYS = Object.keys(fields) as (keyof typeof fields)[];
export type AuditSettings = z.infer<typeof auditSettingsSchema>;

/** With a transaction, uncached settings are read through it instead of the main connection. */
export async function readAuditSettings(
  store: SettingsStoreService,
  transaction?: AuditTransaction,
): Promise<AuditSettings> {
  try {
    const stored = await Promise.all(
      AUDIT_SETTING_KEYS.map(async (key) => {
        const value = await store.getPlainSetting('audit', key, transaction?.settingsHandle);
        return [key, value == null ? undefined : JSON.parse(value)] as const;
      }),
    );
    return auditSettingsSchema.parse(Object.fromEntries(stored));
  } catch {
    throw new ServiceUnavailableException('Audit settings unavailable');
  }
}
