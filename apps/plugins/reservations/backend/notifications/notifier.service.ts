import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CAPACITY_REDUCED_REASON, Clock, PLUGIN_CONTEXT, RESERVATION_CLOCK } from '../constants';
import type { ChangeRequestRow } from '../storage/change-request-table';
import type { ReservationRow } from '../storage/reservation-table';
import { DirectoryService } from '../reservations/directory.service';
import type { ReservationNotifier, TimeSpan } from '../reservations/notifier';
import { ReservationStore } from '../reservations/reservation.store';
import { GlobalSettingsService } from '../settings/global-settings.service';
import { ResourceSettingsService } from '../settings/resource-settings.service';
import { NoticeText, renderNotice } from './format';
import { HostInfoService } from './host-info.service';
import * as lifecycle from './messages';
import * as changes from './messages-change';
import * as ops from './messages-ops';
import type { MessageContext } from './messages';
import type { MaintenanceSpan } from './messages-ops';

/** Notification categories declared in `PluginBackendModule.notificationCategories`. */
export const NOTIFICATION_CATEGORIES = [
  { id: 'bookings', label: { en: 'Reservations: my bookings', de: 'Reservierungen: meine Buchungen' } },
  { id: 'approvals', label: { en: 'Reservations: approvals', de: 'Reservierungen: Genehmigungen' } },
  { id: 'reminders', label: { en: 'Reservations: reminders', de: 'Reservierungen: Erinnerungen' } },
  { id: 'availability', label: { en: 'Reservations: availability', de: 'Reservierungen: Verfügbarkeit' } },
  { id: 'handover', label: { en: 'Reservations: handover', de: 'Reservierungen: Übergabe' } },
  { id: 'overrides', label: { en: 'Reservations: overrides', de: 'Reservierungen: Starts trotz Reservierung' } },
] as const;
export type NotificationCategoryId = (typeof NOTIFICATION_CATEGORIES)[number]['id'];

/** One key per notice and version of the booking: a changed booking is reminded and reported again. */
const noticeKey = (kind: string, r: ReservationRow): string =>
  `reservations:${kind}:${r.id}${r.changeCount > 0 ? `:${r.changeCount}` : ''}`;

/**
 * Sends every notification of the plugin through `context.notifications.dispatch`. Texts are built per
 * recipient language (the host takes one title/body per call, so recipients are grouped by language),
 * times are written in the plugin timezone, and each mail is an admin-editable email template of the plugin
 * (`emailTemplates`) rendered by the host in the recipient's language.
 *
 * Delivery is at-most-once by design: callers claim their persisted flag/notice BEFORE sending, and a
 * failed dispatch is logged and reported as `false` but never retried, so a flaky mail server cannot
 * cause duplicate mails. Notifications never throw into the booking flow.
 */
@Injectable()
export class ReservationNotifications implements ReservationNotifier {
  private readonly logger = new Logger('ReservationsNotifications');

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(HostInfoService) private readonly hostInfo: HostInfoService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(GlobalSettingsService) private readonly globalSettings: GlobalSettingsService,
    @Inject(ResourceSettingsService) private readonly settings: ResourceSettingsService,
    @Inject(ReservationStore) private readonly store: ReservationStore,
    @Inject(RESERVATION_CLOCK) private readonly clock: Clock,
  ) {}

  /** Dispatches one notice to the recipients in their languages. True when every dispatch succeeded. */
  async send(
    category: NotificationCategoryId,
    resourceId: number,
    recipientIds: number[],
    dedupeKey: string,
    build: (m: MessageContext) => NoticeText,
  ): Promise<boolean> {
    const recipients = [...new Set(recipientIds)];
    if (recipients.length === 0) return false;
    try {
      const [resource, timeZone, languages] = await Promise.all([
        this.directory.getResource(resourceId),
        this.globalSettings.getTimezone(),
        this.hostInfo.languagesOf(recipients),
      ]);
      const resourceName = resource?.name ?? `#${resourceId}`;
      const byLanguage = new Map<'en' | 'de', number[]>();
      for (const id of recipients) {
        const lang = languages.get(id) ?? 'en';
        byLanguage.set(lang, [...(byLanguage.get(lang) ?? []), id]);
      }
      for (const [lang, ids] of byLanguage) {
        const rendered = renderNotice(build({ lang, timeZone, resourceName }));
        await this.context.notifications.dispatch({
          category,
          recipients: ids,
          title: rendered.title,
          body: rendered.body,
          url: rendered.url,
          severity: rendered.severity,
          dedupeKey,
          email: rendered.email,
        });
      }
      return true;
    } catch (error) {
      this.logger.warn(`notification ${dedupeKey} failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  private async holderName(userId: number): Promise<string> {
    return (await this.directory.getUserNames([userId])).get(userId) ?? `#${userId}`;
  }

  private async managersExcept(resourceId: number, ...excluded: number[]): Promise<number[]> {
    return (await this.hostInfo.managerIdsOf(resourceId)).filter((id) => !excluded.includes(id));
  }

  // ------------------------------------------------ ReservationNotifier

  async onPending(r: ReservationRow): Promise<void> {
    const [managers, holder] = await Promise.all([
      this.managersExcept(r.resourceId, r.userId),
      this.holderName(r.userId),
    ]);
    await this.send('approvals', r.resourceId, managers, noticeKey('pending', r), (m) =>
      lifecycle.pendingForManagers(m, r, holder),
    );
  }

  async onConfirmed(r: ReservationRow, context: { viaApproval: boolean }): Promise<void> {
    // At-most-once: the claim comes first, so a retry or a double call never sends a second mail.
    if (!(await this.store.claimFlag(r.id, 'confirmationSentAt', this.clock()))) return;
    const settings = this.settings.getCachedSettings(r.resourceId);
    await this.send(
      context.viaApproval ? 'approvals' : 'bookings',
      r.resourceId,
      [r.userId],
      noticeKey('confirmed', r),
      (m) => lifecycle.confirmed(m, r, settings, context.viaApproval),
    );
  }

  async onRejected(r: ReservationRow): Promise<void> {
    await this.send('approvals', r.resourceId, [r.userId], noticeKey('rejected', r), (m) => lifecycle.rejected(m, r));
  }

  async onCancelled(r: ReservationRow, context: { byUserId: number; byHolder: boolean }): Promise<void> {
    await this.send('bookings', r.resourceId, [r.userId], noticeKey('cancelled', r), (m) =>
      context.byHolder ? changes.cancelledByHolder(m, r) : lifecycle.cancelledByManager(m, r),
    );
  }

  async onEndedEarly(r: ReservationRow, context: { byUserId: number }): Promise<void> {
    await this.send('bookings', r.resourceId, [r.userId], noticeKey('ended', r), (m) =>
      context.byUserId === r.userId ? changes.endedByHolder(m, r) : lifecycle.endedEarlyByManager(m, r),
    );
  }

  async onRemoved(r: ReservationRow, context: { byUserId: number | null; reason?: string }): Promise<void> {
    // A holder who switched reservations off themselves knows; a capacity cut always tells the holder.
    const capacityReduced = context.reason === CAPACITY_REDUCED_REASON;
    if (!capacityReduced && context.byUserId === r.userId) return;
    await this.send('bookings', r.resourceId, [r.userId], noticeKey('removed', r), (m) =>
      lifecycle.removed(m, r, capacityReduced),
    );
  }

  async onChanged(
    r: ReservationRow,
    context: { previous: TimeSpan; byHolder: boolean; viaApproval?: boolean },
  ): Promise<void> {
    const by = context.viaApproval ? 'approved' : context.byHolder ? 'holder' : 'manager';
    await this.send(
      by === 'approved' ? 'approvals' : 'bookings',
      r.resourceId,
      [r.userId],
      noticeKey('changed', r),
      (m) => changes.changed(m, r, context.previous, by),
    );
  }

  async onChangeRequested(r: ReservationRow, change: ChangeRequestRow): Promise<void> {
    const [managers, holder] = await Promise.all([
      this.managersExcept(r.resourceId, r.userId),
      this.holderName(r.userId),
    ]);
    await this.send('approvals', r.resourceId, managers, `reservations:change-requested:${change.id}`, (m) =>
      changes.changeRequested(m, r, change, holder),
    );
  }

  async onChangeRejected(
    r: ReservationRow,
    change: ChangeRequestRow,
    { reason }: { reason: string | null },
  ): Promise<void> {
    await this.send('approvals', r.resourceId, [r.userId], `reservations:change-rejected:${change.id}`, (m) =>
      changes.changeRefused(m, r, change, 'rejected', reason),
    );
  }

  async onChangeClosed(
    r: ReservationRow,
    change: ChangeRequestRow,
    { cause }: { cause: 'expired' | 'capacity' | 'disabled' },
  ): Promise<void> {
    await this.send('approvals', r.resourceId, [r.userId], `reservations:change-closed:${change.id}`, (m) =>
      changes.changeRefused(m, r, change, cause, null),
    );
  }

  // ------------------------------------- scheduler / event notifications

  notifyExpired(r: ReservationRow): Promise<boolean> {
    return this.send('approvals', r.resourceId, [r.userId], noticeKey('expired', r), (m) => lifecycle.expired(m, r));
  }

  notifyNoShow(r: ReservationRow): Promise<boolean> {
    const settings = this.settings.getCachedSettings(r.resourceId);
    return this.send('bookings', r.resourceId, [r.userId], noticeKey('no-show', r), (m) =>
      lifecycle.noShow(m, r, settings),
    );
  }

  notifyStillNeeded(r: ReservationRow): Promise<boolean> {
    return this.send('reminders', r.resourceId, [r.userId], noticeKey('still-needed', r), (m) => ops.stillNeeded(m, r));
  }

  notifyReminder24h(r: ReservationRow): Promise<boolean> {
    const settings = this.settings.getCachedSettings(r.resourceId);
    return this.send('reminders', r.resourceId, [r.userId], noticeKey('reminder-24h', r), (m) =>
      ops.reminder24h(m, r, settings),
    );
  }

  /** One notice to the holder of `bookings` (one holder, ordered by start) naming all of them. */
  notifyMaintenance(bookings: ReservationRow[], window: MaintenanceSpan, maintenanceId: number): Promise<boolean> {
    const [first] = bookings;
    return this.send(
      'availability',
      first.resourceId,
      [first.userId],
      `reservations:maintenance:${first.id}:${maintenanceId}`,
      (m) => ops.maintenanceAffected(m, bookings, window),
    );
  }

  /** The time a holder asked for lies in maintenance; the booking itself does not. */
  notifyMaintenanceInRequest(
    r: ReservationRow,
    change: ChangeRequestRow,
    window: MaintenanceSpan,
    maintenanceId: number,
  ): Promise<boolean> {
    const key = `reservations:maintenance-request:${change.id}:${maintenanceId}`;
    return this.send('availability', r.resourceId, [r.userId], key, (m) =>
      changes.maintenanceInRequest(m, r, change, window),
    );
  }

  notifyHealth(r: ReservationRow, kind: 'unhealthy' | 'recovered', reason: string | null): Promise<boolean> {
    return this.send('availability', r.resourceId, [r.userId], noticeKey(`health-${kind}`, r), (m) =>
      kind === 'unhealthy' ? ops.healthUnhealthy(m, r, reason) : ops.healthRecovered(m, r),
    );
  }

  notifyHandover(r: ReservationRow, sessionUserIds: number[]): Promise<boolean> {
    return this.send('handover', r.resourceId, sessionUserIds, noticeKey('handover', r), (m) => ops.handover(m, r));
  }

  /** Overrun: tells the holder and the user whose session still runs. Never touches the session. */
  async notifyOverrun(r: ReservationRow, sessionUserIds: number[]): Promise<boolean> {
    const holder = await this.send('handover', r.resourceId, [r.userId], noticeKey('overrun', r), (m) =>
      ops.overrunForHolder(m, r),
    );
    const user = await this.send('handover', r.resourceId, sessionUserIds, noticeKey('overrun-user', r), (m) =>
      ops.overrunForUser(m, r),
    );
    return holder || user;
  }

  /** A manager started the resource during the holder's booking: holder and the other managers. */
  async notifyOverrideStart(r: ReservationRow, starterId: number): Promise<boolean> {
    const [names, managers] = await Promise.all([
      this.directory.getUserNames([starterId, r.userId]),
      this.managersExcept(r.resourceId, starterId, r.userId),
    ]);
    const starter = names.get(starterId) ?? `#${starterId}`;
    const holder = names.get(r.userId) ?? `#${r.userId}`;
    const toHolder = await this.send('overrides', r.resourceId, [r.userId], noticeKey('override', r), (m) =>
      ops.overrideForHolder(m, r, starter),
    );
    const toManagers = await this.send('overrides', r.resourceId, managers, noticeKey('override-mgr', r), (m) =>
      ops.overrideForManagers(m, r, starter, holder),
    );
    return toHolder || toManagers;
  }
}
