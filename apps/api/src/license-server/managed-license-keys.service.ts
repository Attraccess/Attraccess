import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { verifyKeyList, type KeyListVerification } from '@attraccess/license-server-protocol';
import { AUDIT_RECORDER, AuditRecorder, SYSTEM_AUDIT_ACTOR } from '../audit/recorder/audit-event';
import type { AppConfigType } from '../config/app.config';
import { licenseKeyAuditEvent } from '../license/license-key-audit';
import { acceptedLicensePublicKeys, type LicensePublicKeys } from '../license/test-licenses.gate';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import { SettingsService } from '../settings/settings.service';

export type KeyListRejection = 'bad-signature' | 'wrong-instance' | 'not-newer' | 'invalid';

/** `superseded`: this node stopped syncing while the list was checked, so it stored nothing. */
export type KeyListOutcome =
  | { applied: true; added: number; removed: number; version: number }
  | { applied: false; reason: KeyListRejection | 'superseded' };

/**
 * Verifies a key list with the production key, and when that finds a bad signature, with the TEST key if `publicKeys`
 * has one (development builds only, so that a license server run locally can sign lists with the TEST seed).
 */
export function verifyKeyListWith(token: string, publicKeys: LicensePublicKeys): KeyListVerification {
  const verified = verifyKeyList(token, publicKeys.production);
  if ('reason' in verified && verified.reason === 'bad-signature' && publicKeys.development) {
    return verifyKeyList(token, publicKeys.development);
  }
  return verified;
}

/** Applies the signed key lists of the license server to the managed license keys. Manual keys are never touched. */
@Injectable()
export class ManagedLicenseKeysService {
  private readonly logger = new Logger(ManagedLicenseKeysService.name);
  private applying: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly config: ConfigService,
    private readonly settings: SettingsService,
    private readonly eventEmitter: EventEmitter2,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /**
   * Lists are applied one after another, so two syncs cannot interleave their reads and writes. `mayApply` is asked
   * right before the write: a node that lost the leader lock meanwhile must not store an older list over a newer one.
   */
  applyKeyList(token: string, instanceId: string, mayApply: () => boolean = () => true): Promise<KeyListOutcome> {
    const run = this.applying.then(() => this.apply(token, instanceId, mayApply));
    this.applying = run.catch(() => undefined);
    return run;
  }

  /** The version of the stored list for this instance (0 when none, or when it came from another registration). */
  async knownVersion(instanceId: string): Promise<number> {
    const stored = await this.settings.getManagedLicenseKeyState();
    return stored?.instanceId === instanceId ? stored.version : 0;
  }

  private async apply(token: string, instanceId: string, mayApply: () => boolean): Promise<KeyListOutcome> {
    const appConfig = this.config.get<AppConfigType>('app');
    const verified: KeyListVerification = appConfig
      ? verifyKeyListWith(token, acceptedLicensePublicKeys(appConfig))
      : { ok: false, reason: 'malformed' };
    if ('reason' in verified) {
      this.logger.warn(`Rejected a key list from the license server (${verified.reason}); nothing changed.`);
      return { applied: false, reason: verified.reason === 'bad-signature' ? 'bad-signature' : 'invalid' };
    }
    const list = verified.payload;
    if (list.instanceId !== instanceId) {
      this.logger.warn('Rejected a key list for another instance; nothing changed.');
      return { applied: false, reason: 'wrong-instance' };
    }
    const stored = await this.settings.getManagedLicenseKeyState();
    if (stored?.instanceId === list.instanceId && list.version <= stored.version) {
      this.logger.warn(`Rejected key list version ${list.version}: version ${stored.version} is already applied.`);
      return { applied: false, reason: 'not-newer' };
    }

    const before = new Map((stored?.keys ?? []).map((entry) => [entry.key, entry.lid]));
    const after = new Map(list.keys.map((entry) => [entry.key, entry.lid]));
    const added = list.keys.filter((entry) => !before.has(entry.key));
    const removed = (stored?.keys ?? []).filter((entry) => !after.has(entry.key));

    if (!mayApply()) return { applied: false, reason: 'superseded' };
    await this.settings.setManagedLicenseKeyState({
      instanceId: list.instanceId,
      version: list.version,
      keys: list.keys.map(({ lid, key }) => ({ lid, key })),
    });
    try {
      for (const entry of added) await this.record('added', entry);
      for (const entry of removed) await this.record('removed', entry);
    } finally {
      // Once, after the audit: the event may restart the server.
      this.eventEmitter.emit(LICENSE_KEY_CHANGED_EVENT);
    }
    return { applied: true, added: added.length, removed: removed.length, version: list.version };
  }

  private async record(kind: 'added' | 'removed', entry: { lid: string; key: string }): Promise<void> {
    try {
      await this.audit.record(
        licenseKeyAuditEvent(`settings.managed_license_key.${kind}`, entry.key, SYSTEM_AUDIT_ACTOR, {
          licenseId: entry.lid,
        }),
      );
    } catch (error) {
      // The change is applied; a failed audit write must not undo it or stop the other entries.
      this.logger.error(`Could not audit the managed license key change (${(error as Error)?.name}).`);
    }
  }
}
