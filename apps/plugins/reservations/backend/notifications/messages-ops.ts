import type { ReservationRow } from '../storage/reservation-table';
import type { ResourceSettings } from '../settings/settings.model';
import { NoticeText, ROUTES, checkInRules, formatDateTime, formatRange, formatTime, pick } from './format';
import { bookingVariables, checkInVariables, slotVariables } from './email/variables';
import type { MessageContext, Span } from './messages';

const when = (m: MessageContext, r: Span) => formatRange(r.startTime, r.endTime, m);

/** 48h before the start: "are you still coming?" with confirm / cancel deep links (no tokens, no side effects). */
export function stillNeeded(m: MessageContext, r: ReservationRow): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'still-needed', variables: bookingVariables(m, r) },
    title: pick(lang, `Are you still coming? ${resourceName}`, `Kommen Sie noch? ${resourceName}`),
    lines: [
      pick(
        lang,
        `Your booking of ${resourceName} for ${when(m, r)} starts within the next two days. Are you still coming? Confirm that you still need it, or cancel it so others can book the time. If you do not answer, the booking stays.`,
        `Ihre Reservierung von ${resourceName} für ${when(m, r)} beginnt in den nächsten zwei Tagen. Kommen Sie noch? Bestätigen Sie, dass Sie sie noch brauchen, oder stornieren Sie sie, damit andere die Zeit buchen können. Ohne Antwort bleibt die Reservierung bestehen.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
  };
}

export function reminder24h(m: MessageContext, r: ReservationRow, settings: ResourceSettings): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: {
      template: 'reminder-24h',
      variables: { ...bookingVariables(m, r), checkIn: checkInVariables(settings, lang) },
    },
    title: pick(
      lang,
      `Reminder: ${resourceName} from ${formatTime(r.startTime, m)}`,
      `Erinnerung: ${resourceName} ab ${formatTime(r.startTime, m)}`,
    ),
    lines: [
      pick(
        lang,
        `You have booked ${resourceName} for ${when(m, r)}.`,
        `Sie haben ${resourceName} für ${when(m, r)} reserviert.`,
      ),
      checkInRules(settings, lang),
    ],
    path: ROUTES.reservation(r.id),
  };
}

export interface MaintenanceSpan {
  startTime: Date;
  endTime: Date | null;
  reason: string | null;
}

/**
 * One notice per holder and maintenance, listing every booking of that holder it newly affects (ordered by
 * start). `reservation.*` still describes the first booking for templates stored before the list existed.
 */
export function maintenanceAffected(
  m: MessageContext,
  bookings: readonly ReservationRow[],
  window: MaintenanceSpan,
): NoticeText {
  const { lang, resourceName } = m;
  const [first] = bookings;
  const single = bookings.length === 1;
  const list = bookings.map((r) => when(m, r)).join('; ');
  const until = window.endTime
    ? pick(lang, ` until ${formatDateTime(window.endTime, m)}`, ` bis ${formatDateTime(window.endTime, m)}`)
    : pick(lang, ' (no end announced yet)', ' (noch ohne angekündigtes Ende)');
  const affected = single
    ? pick(
        lang,
        `Your booking (${list}) overlaps this period and was not cancelled automatically.`,
        `Ihre Reservierung (${list}) überschneidet sich mit diesem Zeitraum und wurde nicht automatisch storniert.`,
      )
    : pick(
        lang,
        `These bookings of yours overlap this period and were not cancelled automatically: ${list}.`,
        `Diese Reservierungen von Ihnen überschneiden sich mit diesem Zeitraum und wurden nicht automatisch storniert: ${list}.`,
      );
  return {
    email: {
      template: 'maintenance-affected',
      variables: {
        ...bookingVariables(m, first),
        maintenance: {
          start: formatDateTime(window.startTime, m),
          end: window.endTime ? formatDateTime(window.endTime, m) : '',
          hasEnd: !!window.endTime,
          reason: window.reason ?? '',
          bookings: list,
          single,
        },
      },
    },
    title: pick(
      lang,
      `Maintenance affects your booking: ${resourceName}`,
      `Wartung betrifft Ihre Reservierung: ${resourceName}`,
    ),
    lines: [
      pick(
        lang,
        `${resourceName} is in maintenance from ${formatDateTime(window.startTime, m)}${until}. ${affected} You may not be able to use the resource.`,
        `${resourceName} befindet sich ab ${formatDateTime(window.startTime, m)}${until} in Wartung. ${affected} Möglicherweise können Sie die Ressource nicht nutzen.`,
      ),
      ...(window.reason ? [pick(lang, `Reason: ${window.reason}`, `Grund: ${window.reason}`)] : []),
    ],
    path: single ? ROUTES.reservation(first.id) : ROUTES.mine,
    severity: 'warning',
  };
}

export function healthUnhealthy(m: MessageContext, r: ReservationRow, reason: string | null): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'health-unhealthy', variables: { ...bookingVariables(m, r), health: { reason: reason ?? '' } } },
    title: pick(lang, `${resourceName} has a problem`, `${resourceName} hat ein Problem`),
    lines: [
      pick(
        lang,
        `${resourceName} was reported as unhealthy. Your booking (${when(m, r)}) is affected and may not be usable.`,
        `${resourceName} wurde als gestört gemeldet. Ihre Reservierung (${when(m, r)}) ist betroffen und kann möglicherweise nicht genutzt werden.`,
      ),
      ...(reason ? [`${pick(lang, 'Details', 'Details')}: ${reason}`] : []),
    ],
    path: ROUTES.reservation(r.id),
    severity: 'warning',
  };
}

export function healthRecovered(m: MessageContext, r: ReservationRow): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'health-recovered', variables: bookingVariables(m, r) },
    title: pick(lang, `${resourceName} works again`, `${resourceName} funktioniert wieder`),
    lines: [
      pick(
        lang,
        `${resourceName} is healthy again. Your booking (${when(m, r)}) can go ahead.`,
        `${resourceName} funktioniert wieder. Ihre Reservierung (${when(m, r)}) kann stattfinden.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
  };
}

/** To users with a running session shortly before someone else's booking starts (not the holder: slot only). */
export function handover(m: MessageContext, r: Span): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'handover', variables: slotVariables(m, r) },
    title: pick(lang, `${resourceName} is reserved soon`, `${resourceName} ist bald reserviert`),
    lines: [
      pick(
        lang,
        `${resourceName} is reserved from ${formatTime(r.startTime, m)}. Please end your session in time.`,
        `${resourceName} ist ab ${formatTime(r.startTime, m)} reserviert. Bitte beenden Sie Ihre Sitzung rechtzeitig.`,
      ),
    ],
    severity: 'warning',
  };
}

/** Booking started while another user's session still runs: to the holder. */
export function overrunForHolder(m: MessageContext, r: ReservationRow): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'overrun-holder', variables: bookingVariables(m, r) },
    title: pick(lang, `${resourceName} is still in use`, `${resourceName} ist noch in Benutzung`),
    lines: [
      pick(
        lang,
        `Your booking of ${resourceName} has started (${when(m, r)}), but another user's session is still running. The session is not ended automatically; the resource should be free shortly.`,
        `Ihre Reservierung von ${resourceName} hat begonnen (${when(m, r)}), aber die Sitzung einer anderen Person läuft noch. Die Sitzung wird nicht automatisch beendet; die Ressource sollte in Kürze frei sein.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
    severity: 'warning',
  };
}

/** Booking started while another user's session still runs: to that user (not the holder: slot only). */
export function overrunForUser(m: MessageContext, r: Span): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'overrun-user', variables: slotVariables(m, r) },
    title: pick(lang, `Please finish on ${resourceName}`, `Bitte beenden Sie die Nutzung von ${resourceName}`),
    lines: [
      pick(
        lang,
        `${resourceName} has been reserved since ${formatTime(r.startTime, m)} (until ${formatTime(r.endTime, m)}). Please end your session now; it is not ended automatically.`,
        `${resourceName} ist seit ${formatTime(r.startTime, m)} reserviert (bis ${formatTime(r.endTime, m)}). Bitte beenden Sie Ihre Sitzung jetzt; sie wird nicht automatisch beendet.`,
      ),
    ],
    severity: 'warning',
  };
}

/** A maintainer started the resource during the holder's booking: to the holder. */
export function overrideForHolder(m: MessageContext, r: ReservationRow, starterName: string): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'override-holder', variables: { ...bookingVariables(m, r), actor: { name: starterName } } },
    title: pick(
      lang,
      `${resourceName} was started during your booking`,
      `${resourceName} wurde während Ihrer Reservierung gestartet`,
    ),
    lines: [
      pick(
        lang,
        `${starterName} (a manager) started ${resourceName} during your booking (${when(m, r)}).`,
        `${starterName} (verwaltende Person) hat ${resourceName} während Ihrer Reservierung (${when(m, r)}) gestartet.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
    severity: 'warning',
  };
}

/** A maintainer started the resource during someone's booking: to the other managers. */
export function overrideForManagers(
  m: MessageContext,
  r: ReservationRow,
  starterName: string,
  holderName: string,
): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: {
      template: 'override-managers',
      variables: { ...bookingVariables(m, r), actor: { name: starterName }, holder: { name: holderName } },
    },
    title: pick(lang, `Override start on ${resourceName}`, `Start trotz Reservierung an ${resourceName}`),
    lines: [
      pick(
        lang,
        `${starterName} started ${resourceName} during the booking of ${holderName} (${when(m, r)}).`,
        `${starterName} hat ${resourceName} während der Reservierung von ${holderName} (${when(m, r)}) gestartet.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
  };
}
