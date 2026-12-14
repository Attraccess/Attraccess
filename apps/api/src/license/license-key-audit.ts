import { auditSubjectKeyId } from '../audit/policies/administration';
import type { AuditActor, AuditEvent } from '../audit/recorder/audit-event';
import { licenseKeyId, licenseKeyKind } from './license.service';

export type LicenseKeyAuditAction =
  | 'settings.license_key.added'
  | 'settings.license_key.removed'
  | 'settings.managed_license_key.added'
  | 'settings.managed_license_key.removed';

/**
 * The audit event of a stored license key that was added or removed: its fingerprint and kind, never the key. A managed
 * key (`licenseId` set) belongs to the `app.managedLicenseKeys` setting and names the license server as its origin.
 */
export function licenseKeyAuditEvent(
  action: LicenseKeyAuditAction,
  key: string,
  actor: AuditActor,
  managed?: { licenseId: string },
): AuditEvent<'administration'> {
  const settingKey = managed ? 'app.managedLicenseKeys' : 'app.licenseKeys';
  return {
    domain: 'administration',
    action,
    actor,
    subject: { type: 'setting', id: auditSubjectKeyId(settingKey) },
    details: {
      settingKey,
      ...(managed ? { licenseId: managed.licenseId } : {}),
      licenseKeyId: licenseKeyId(key),
      licenseKeyKind: licenseKeyKind(key),
      ...(managed ? { origin: 'license-server' } : {}),
    },
  };
}
