import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { auditSubjectKeyId } from '../audit/policies/administration';
import { AUDIT_RECORDER, AuditActor, AuditRecorder } from '../audit/recorder/audit-event';
import { AppConfigType } from '../config/app.config';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import { SettingsService } from '../settings/settings.service';
import { LicenseKeyDto } from './dtos/license-key.dto';
import { LicenseService, licenseKeyId, licenseKeyKind, resolveLicenseKey } from './license.service';

export const MAX_LICENSE_KEYS = 20;

/** Administration of the stored license keys. Keys go in and never come out again. */
@Injectable()
export class LicenseKeysService {
  constructor(
    private readonly licenseService: LicenseService,
    private readonly settingsService: SettingsService,
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  list(): Promise<LicenseKeyDto[]> {
    return this.licenseService.getLicenseKeyStates();
  }

  /** Stores the key after it verified; an invalid, duplicate or surplus key stores nothing. */
  async add(licenseKey: string, actor: AuditActor): Promise<LicenseKeyDto> {
    const key = licenseKey.trim();
    this.assertCanAdd(key, await this.settingsService.getLicenseKeys());

    const state = await resolveLicenseKey(
      key,
      () => this.settingsService.getUrl(),
      this.configService.getOrThrow<AppConfigType>('app').LICENSO_PUBLIC_KEY,
    );
    if (!state.valid) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'LICENSE_KEY_INVALID',
        message: `The license key is not valid: ${state.reason}`,
        reason: state.reason,
      });
    }

    await this.settingsService.updateLicenseKeys((keys) => {
      // Again: another request may have stored keys while this one was verified.
      this.assertCanAdd(key, keys);
      return [...keys, key];
    });
    await this.changed('settings.license_key_added', key, actor);
    return state;
  }

  async remove(id: string, actor: AuditActor): Promise<void> {
    let removed: string | undefined;
    await this.settingsService.updateLicenseKeys((keys) => {
      removed = keys.find((key) => licenseKeyId(key) === id);
      if (removed === undefined) throw new NotFoundException('No license key with this id is stored');
      return keys.filter((key) => key !== removed);
    });
    await this.changed('settings.license_key_removed', removed as string, actor);
  }

  private assertCanAdd(key: string, keys: string[]): void {
    if (keys.includes(key)) {
      throw new ConflictException({
        statusCode: 409,
        code: 'LICENSE_KEY_DUPLICATE',
        message: 'This license key is already stored',
      });
    }
    if (keys.length >= MAX_LICENSE_KEYS) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'LICENSE_KEY_LIMIT_REACHED',
        message: `No more than ${MAX_LICENSE_KEYS} license keys can be stored`,
      });
    }
  }

  private async changed(
    action: 'settings.license_key_added' | 'settings.license_key_removed',
    key: string,
    actor: AuditActor,
  ): Promise<void> {
    try {
      await this.audit.record({
        domain: 'administration',
        action,
        actor,
        subject: { type: 'setting', id: auditSubjectKeyId('app.licenseKeys') },
        details: {
          settingKey: 'app.licenseKeys',
          licenseKeyId: licenseKeyId(key),
          licenseKeyKind: licenseKeyKind(key),
        },
      });
    } finally {
      // Last: the event may restart the server.
      this.eventEmitter.emit(LICENSE_KEY_CHANGED_EVENT);
    }
  }
}
