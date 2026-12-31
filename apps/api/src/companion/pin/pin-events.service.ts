// What people do with the PIN of a PC or iPad, as entries of the audit log. The app keeps every event until it hears
// here that it arrived, so an event may come twice, late, or long after it happened.
import {
  type AuditPhotoReason,
  type CompanionDeviceRecord,
  type PinPhotoSettings,
  takesPinPhotos,
} from '@attraccess/application-models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { plainToInstance } from 'class-transformer';
import { isUUID, validate } from 'class-validator';
import { AUDIT_PHOTO_STORE, type AuditPhotoStore, type NewAuditPhoto } from '../../audit/photos/audit-photo-store.port';
import { auditSubjectKeyId } from '../../audit/policies/administration';
import { AUDIT_RECORDER, type AuditRecorder, SYSTEM_AUDIT_ACTOR } from '../../audit/recorder/audit-event';
import type { TransactionScope } from '../../database/unit-of-work';
import { auditedLine } from '../../devices/audited-line';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from '../companion-device.port';
import { COMPANION_PROVIDER } from '../devices/companion-description';
import { isIpad } from '../ipad';
import { PIN_EVENT_STORE, type PinEventStore } from './pin-event-store.port';
import { PinPhotoSettingsService } from './pin-photo-settings.service';
import { CompanionPinEventAnswerDto, CompanionPinEventDto } from './pin.dto';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
export const PIN_EVENTS_PER_HOUR = { perDevice: 600, total: 6000 };
// The totals count for devices no machine uses yet. Any app may register, so without them made-up devices could fill the
// disk; if they counted for the others too, made-up devices could keep those out of the audit log.
/** As the app itself; a server must not rely on that. */
export const PIN_TRIES_WITH_PHOTOS_PER_HOUR = 20;
export const ALL_TRIES_WITH_PHOTOS_PER_HOUR = 100;
/** Nobody can tell when something older happened: the clock of the device was wrong, and was set since. */
const OLDEST_EVENT_MS = 366 * DAY_MS;
/** An app that was switched off for longer than this may send an event a second time. */
const REMEMBER_MS = 400 * DAY_MS;

/** A message may have been on its way for so long. A clock that is behind by less than this counts as right. */
const LONGEST_WAY_MS = 2 * 60 * 1000;

/** By the clock of the server. Undefined when nobody can tell. Never in the future. */
export function happenedAt(
  event: Pick<CompanionPinEventDto, 'happenedAt' | 'sentAt'>,
  now: number,
): string | undefined {
  const age = Math.max(0, event.sentAt - event.happenedAt);
  const way = now - event.sentAt;
  const sentAt = way >= 0 && way <= LONGEST_WAY_MS ? event.sentAt : now;
  return age > OLDEST_EVENT_MS ? undefined : new Date(sentAt - age).toISOString();
}

/** `triesWithPhotos`: how many of all devices together may have photos within an hour. */
type RecordSettings = PinPhotoSettings & { triesWithPhotos: number };

@Injectable()
export class PinEventsService {
  private readonly logger = new Logger(PinEventsService.name);

  constructor(
    @Inject(COMPANION_DEVICE_STORE) private readonly devices: CompanionDeviceStore,
    @Inject(PIN_EVENT_STORE) private readonly events: PinEventStore,
    @Inject(AUDIT_PHOTO_STORE) private readonly photos: AuditPhotoStore,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly photoSettings: PinPhotoSettingsService,
  ) {}

  /** Null: not even an answer is possible. Never rejects, so that the app always hears what to do with the event. */
  async report(deviceId: number, body: unknown): Promise<CompanionPinEventAnswerDto | null> {
    const id = (body as { id?: unknown } | null)?.id;
    if (!isUUID(id)) return null;
    const answer = (status: CompanionPinEventAnswerDto['status'], photos = false) => ({
      id: String(id),
      status,
      photos,
    });
    // An app may send null for what it leaves out.
    const given = Object.fromEntries(Object.entries(body as object).filter(([, value]) => value !== null));
    const event = plainToInstance(CompanionPinEventDto, given);
    if ((await validate(event, { whitelist: true })).length) {
      // Whatever it is, this server will never be able to record it.
      this.logger.warn(`Device ${deviceId} reported a PIN event this server does not understand`);
      return answer('ignored');
    }
    const operationId = event.id.toLowerCase();
    try {
      const device = await this.devices.findDevice(deviceId);
      if (!device) return answer('later');
      // Nobody can quit an app on an iPad.
      if (event.kind === 'pin_quit' && isIpad(device.platform)) return answer('ignored');
      const settings = await this.photoSettings.of(device);
      if (!settings.recorded) {
        // The app may have missed that it was recorded before, and now deletes the photos along with the event.
        for (const { camera } of event.cameras ?? [])
          await this.photos.giveUp({ operationId, camera, deviceId }, 'switched_off');
        return answer('ignored');
      }
      const isUsed = (await this.devices.findResourcesControlledBy(deviceId)).length > 0;
      const limits = isUsed ? { ...PIN_EVENTS_PER_HOUR, total: Infinity } : PIN_EVENTS_PER_HOUR;
      const triesWithPhotos = isUsed ? Infinity : ALL_TRIES_WITH_PHOTOS_PER_HOUR;
      const result = await this.events.recordOnce({ operationId, deviceId }, limits, (scope) =>
        this.record(device, { ...event, id: operationId }, { ...settings, triesWithPhotos }, scope),
      );
      if (result === 'over_limit') {
        this.logger.warn(`A PIN event of device ${deviceId} has to wait: too many were recorded within an hour`);
        return answer('later');
      }
      if (result === 'foreign') return answer('ignored');
      const photos = event.cameras?.length ? await this.photos.findByOperations([operationId]) : [];
      return answer(
        'recorded',
        photos.some(({ state }) => state === 'waiting'),
      );
    } catch (error) {
      this.logger.error(`A PIN event of device ${deviceId} was not recorded: ${(error as Error).message}`);
      return answer('later');
    }
  }

  private async record(
    device: CompanionDeviceRecord,
    event: CompanionPinEventDto,
    settings: RecordSettings,
    scope: TransactionScope,
  ): Promise<void> {
    const isWrongPin = event.kind === 'pin_entered' && !event.succeeded;
    const time = happenedAt(event, Date.now());
    const receipt = await this.audit.record(
      {
        domain: 'administration',
        action: `device.${event.kind}`,
        operationId: event.id,
        actor: SYSTEM_AUDIT_ACTOR,
        subject: { type: 'device', id: auditSubjectKeyId(`${COMPANION_PROVIDER}/${device.id}`) },
        outcome: event.succeeded ? 'succeeded' : 'failed',
        details: {
          provider: COMPANION_PROVIDER,
          deviceId: String(device.id),
          deviceName: auditedLine(device.name),
          ...(time !== undefined && { happenedAt: time }),
          ...(isWrongPin && event.wrongTries !== undefined && { wrongTries: event.wrongTries }),
          ...(event.kind === 'pin_entered' && event.purpose !== undefined && { purpose: event.purpose }),
          ...(event.lost !== undefined && { entriesLost: event.lost }),
        },
      },
      scope,
    );
    // Takes back that the event is known. It comes again, and then the settings say whether it is recorded at all.
    if (receipt.status !== 'recorded') throw new Error('the audit log did not take it');
    if (isWrongPin && isIpad(device.platform))
      await this.photos.add(await this.expected(device, event, settings, scope), scope);
  }

  private async expected(
    device: CompanionDeviceRecord,
    { id, cameras = [] }: CompanionPinEventDto,
    settings: RecordSettings,
    scope: TransactionScope,
  ): Promise<NewAuditPhoto[]> {
    const refusal = await this.refusal(device.id, cameras, settings, scope);
    return cameras.map(({ camera, problem }) => ({
      operationId: id,
      camera,
      deviceId: device.id,
      reason: problem ?? refusal,
    }));
  }

  private async refusal(
    deviceId: number,
    cameras: NonNullable<CompanionPinEventDto['cameras']>,
    settings: RecordSettings,
    scope: TransactionScope,
  ): Promise<AuditPhotoReason | null> {
    if (cameras.every(({ problem }) => problem)) return null;
    if (!takesPinPhotos(settings)) return 'switched_off';
    const since = new Date(Date.now() - HOUR_MS);
    const { ofDevice, total } = await this.photos.countEntriesWithPhotos(deviceId, since, scope);
    const isFull = ofDevice >= PIN_TRIES_WITH_PHOTOS_PER_HOUR || total >= settings.triesWithPhotos;
    return isFull ? 'limit_reached' : null;
  }

  @Interval(HOUR_MS)
  async cleanup(): Promise<void> {
    await this.events
      .forgetBefore(new Date(Date.now() - REMEMBER_MS))
      .catch((error: unknown) => this.logger.error(`Old PIN events were not removed: ${(error as Error).message}`));
  }
}
