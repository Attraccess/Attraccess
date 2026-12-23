import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AUDIT_RECORDER, AuditActor, AuditRecorder } from '../audit/recorder/audit-event';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import { SettingsService } from '../settings/settings.service';
import { LicenseKeyDto } from './dtos/license-key.dto';
import { licenseKeyAuditEvent } from './license-key-audit';
import { LicenseService, licenseKeyId, type ResolvedLicenseKey } from './license.service';

export const MAX_LICENSE_KEYS = 20;

/** Administration of the stored license keys. Keys go in and never come out again. */
@Injectable()
export class LicenseKeysService implements OnModuleInit {
  constructor(
    private readonly licenseService: LicenseService,
    private readonly settingsService: SettingsService,
    private readonly eventEmitter: EventEmitter2,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /**
   * The setup and the system settings store a single key: they refuse an invalid one like {@link add}. The setup also
   * reports whether the stored keys give a valid license.
   */
  onModuleInit(): void {
    this.settingsService.useLicenseChecks({
      key: async (key, url) => {
        await this.assertValid(key, url);
      },
      stored: async () => (await this.licenseService.getLicenseData()).valid,
    });
  }

  async list(): Promise<LicenseKeyDto[]> {
    return (await this.licenseService.getLicenseKeyStates()).map((state) => ({
      ...state,
      source: state.source ?? 'manual',
    }));
  }

  /** Stores the key after it verified; an invalid, duplicate or surplus key stores nothing. */
  async add(licenseKey: string, actor: AuditActor): Promise<LicenseKeyDto> {
    const key = licenseKey.trim();
    this.assertCanAdd(key, await this.settingsService.getLicenseKeys());

    const state = await this.assertValid(key);

    await this.settingsService.updateLicenseKeys((keys) => {
      // Again: another request may have stored keys while this one was verified.
      this.assertCanAdd(key, keys);
      return [...keys, key];
    });
    await this.changed('settings.license_key.added', key, actor);
    return { ...state, source: 'manual' };
  }

  private async assertValid(key: string, url: string | null = null): Promise<ResolvedLicenseKey> {
    const [state] = await this.licenseService.resolveKeys([key], url);
    if (state.valid) return state;
    throw new BadRequestException({
      statusCode: 400,
      code: 'LICENSE_KEY_INVALID',
      message: `The license key is not valid: ${state.reason}`,
      reason: state.reason,
    });
  }

  async remove(id: string, actor: AuditActor): Promise<void> {
    await this.assertNotManaged(id);
    let removed: string | undefined;
    await this.settingsService.updateLicenseKeys((keys) => {
      removed = keys.find((key) => licenseKeyId(key) === id);
      if (removed === undefined) throw new NotFoundException('No license key with this id is stored');
      return keys.filter((key) => key !== removed);
    });
    await this.changed('settings.license_key.removed', removed as string, actor);
  }

  /** Managed keys belong to the license server: it removes them, an administrator cannot. */
  private async assertNotManaged(id: string): Promise<void> {
    const managed = await this.settingsService.getManagedLicenseKeyState();
    if (!managed?.keys.some((entry) => licenseKeyId(entry.key) === id)) return;
    if ((await this.settingsService.getLicenseKeys()).some((key) => licenseKeyId(key) === id)) return;
    throw new ConflictException({
      statusCode: 409,
      code: 'LICENSE_KEY_MANAGED',
      message: 'This license key is managed by the license server and cannot be removed here',
    });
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
    action: 'settings.license_key.added' | 'settings.license_key.removed',
    key: string,
    actor: AuditActor,
  ): Promise<void> {
    try {
      await this.audit.record(licenseKeyAuditEvent(action, key, actor));
    } finally {
      // Last: the event may restart the server.
      this.eventEmitter.emit(LICENSE_KEY_CHANGED_EVENT);
    }
  }
}
