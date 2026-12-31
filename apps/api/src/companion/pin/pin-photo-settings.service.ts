import type { CompanionDeviceRecord, PinPhotoSettings } from '@attraccess/application-models';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { isDeepStrictEqual } from 'node:util';
import { AUDIT_SETTING_KEYS, readAuditSettings } from '../../audit/audit.config';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import type { PHOTO_CHOICES } from '../../audit/policies/device-pin';
import { AUDIT_RECORDER, type AuditActor, type AuditRecorder } from '../../audit/recorder/audit-event';
import { ClusterService } from '../../cluster/cluster.service';
import { auditedLine } from '../../devices/audited-line';
import { AUDIT_SETTINGS_CHANGED_EVENT } from '../../settings/constants';
import { SettingsStoreService } from '../../settings/settings-store.service';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from '../companion-device.port';
import { CompanionGatewayService } from '../companion-gateway.service';
import { COMPANION_PROVIDER } from '../devices/companion-description';
import { isIpad } from '../ipad';

/** To the other API nodes. With a device: its choice changed; without: the audit settings did. */
export const PIN_PHOTOS_CHANGED_MESSAGE = 'companion.pin-photos-changed';

const choiceText = (chosen: boolean | null): (typeof PHOTO_CHOICES)[number] =>
  chosen === null ? 'not_chosen' : chosen ? 'yes' : 'no';

/** Whether iPads take photos after a wrong PIN: what decides it, and telling every open app when that changes. */
@Injectable()
export class PinPhotoSettingsService implements OnModuleInit {
  private readonly logger = new Logger(PinPhotoSettingsService.name);

  constructor(
    @Inject(COMPANION_DEVICE_STORE) private readonly devices: CompanionDeviceStore,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly gateway: CompanionGatewayService,
    private readonly settings: SettingsStoreService,
    private readonly cluster: ClusterService,
  ) {}

  onModuleInit(): void {
    this.cluster.bus.on(PIN_PHOTOS_CHANGED_MESSAGE, async (payload) => {
      const { deviceId } = (payload ?? {}) as { deviceId?: number };
      if (deviceId !== undefined) return this.tell([deviceId]);
      for (const key of AUDIT_SETTING_KEYS) this.settings.forget('audit', key);
      await this.tell(this.gateway.connectedIpads());
    });
  }

  /** Rejects when the settings cannot be read. */
  async of({ pinPhotos }: Pick<CompanionDeviceRecord, 'pinPhotos'>): Promise<PinPhotoSettings> {
    const audit = await readAuditSettings(this.settings);
    return {
      allowed: audit.pin_photos_allowed,
      recorded: audit.enabled && audit.domains.includes('administration'),
      chosen: pinPhotos,
      notice: audit.pin_photos_notice,
    };
  }

  /** For the sign-in, which must not fail over this: without an answer the app goes on with what it heard last. */
  async forApp(device: Pick<CompanionDeviceRecord, 'pinPhotos'>): Promise<PinPhotoSettings | undefined> {
    return this.of(device).catch((error: unknown) => {
      this.logger.warn(`Could not read whether iPads take photos: ${(error as Error).message}`);
      return undefined;
    });
  }

  async requireIpad(deviceId: number): Promise<CompanionDeviceRecord> {
    const device = await this.devices.findDevice(deviceId);
    if (!device) throw new NotFoundException(`Companion device ${deviceId} not found`);
    if (!isIpad(device.platform)) throw new BadRequestException('Only iPads take photos after a wrong PIN.');
    return device;
  }

  /** `first`: the answer given in the app, which counts only while there is none. */
  async choose(deviceId: number, photos: boolean, actor: AuditActor, { first = false } = {}): Promise<void> {
    const device = await this.requireIpad(deviceId);
    const changed = await this.devices.setPinPhotos(deviceId, photos, first);
    if (changed) {
      await this.audit.record({
        domain: 'administration',
        action: 'device.pin_photos_updated',
        actor,
        subject: { type: 'device', id: auditSubjectKeyId(`${COMPANION_PROVIDER}/${deviceId}`) },
        details: {
          provider: COMPANION_PROVIDER,
          deviceId: String(deviceId),
          deviceName: auditedLine(device.name),
          'before.pinPhotos': choiceText(changed.before),
          'after.pinPhotos': choiceText(photos),
        },
      });
    }
    // Also without a change: an app whose answer came too late hears which one counts.
    await this.tell([deviceId]);
    if (changed) void this.cluster.bus.broadcast(PIN_PHOTOS_CHANGED_MESSAGE, { deviceId });
  }

  @OnEvent(AUDIT_SETTINGS_CHANGED_EVENT)
  async auditSettingsChanged(): Promise<void> {
    void this.cluster.bus.broadcast(PIN_PHOTOS_CHANGED_MESSAGE, {});
    await this.tell(this.gateway.connectedIpads());
  }

  /** After a sign-in: whether something changed since `told` was read, before the iPad counted as connected. Never rejects. */
  async catchUp(deviceId: number, told: PinPhotoSettings | undefined): Promise<void> {
    await this.tell([deviceId], told);
  }

  private async tell(deviceIds: number[], told?: PinPhotoSettings): Promise<void> {
    for (const deviceId of deviceIds.filter((id) => this.gateway.isConnected(id))) {
      try {
        const device = await this.devices.findDevice(deviceId);
        const settings = device && (await this.of(device));
        if (settings && !isDeepStrictEqual(settings, told)) this.gateway.sendPinPhotoSettings(deviceId, settings);
      } catch (error) {
        this.logger.error(`Could not tell iPad ${deviceId} about its photos: ${(error as Error).message}`);
      }
    }
  }
}
