import type { ChangeRequestRow } from '../storage/change-request-table';
import type { ReservationRow } from '../storage/reservation-table';
import type { TimeSpan } from '../reservations/notifier';
import { bookingVariables } from './email/variables';
import { type NoticeText, ROUTES, formatDateTime, formatRange, formatTime, pick } from './format';
import type { MessageContext } from './messages';
import type { MaintenanceSpan } from './messages-ops';

const when = (m: MessageContext, r: TimeSpan) => formatRange(r.startTime, r.endTime, m);

/** Who moved the booking. `approved`: a manager accepted the holder's change request. */
export type ChangedBy = 'holder' | 'manager' | 'approved';

/** Holder: the booking has a new time. */
export function changed(m: MessageContext, r: ReservationRow, previous: TimeSpan, by: ChangedBy): NoticeText {
  const { lang, resourceName } = m;
  const old = when(m, previous);
  const next = when(m, r);
  const texts: Record<ChangedBy, string> = {
    holder: pick(
      lang,
      `You changed your booking of ${resourceName}. New time: ${next}. Before: ${old}.`,
      `Sie haben Ihre Reservierung von ${resourceName} geändert. Neue Zeit: ${next}. Vorher: ${old}.`,
    ),
    manager: pick(
      lang,
      `A manager changed your booking of ${resourceName}. New time: ${next}. Before: ${old}.`,
      `Eine verwaltende Person hat Ihre Reservierung von ${resourceName} geändert. Neue Zeit: ${next}. Vorher: ${old}.`,
    ),
    approved: pick(
      lang,
      `The new time of your booking of ${resourceName} was approved. New time: ${next}. Before: ${old}.`,
      `Die neue Zeit Ihrer Reservierung von ${resourceName} wurde genehmigt. Neue Zeit: ${next}. Vorher: ${old}.`,
    ),
  };
  const comment = by === 'approved' ? r.decisionReason : null;
  const pending = r.status === 'pending';
  return {
    email: {
      template: 'changed',
      variables: {
        ...bookingVariables(m, r),
        change: {
          previousWhen: old,
          byHolder: by === 'holder',
          byManager: by === 'manager',
          approved: by === 'approved',
          pending,
          reason: comment ?? '',
        },
      },
    },
    title: pick(lang, `Booking changed: ${resourceName}`, `Reservierung geändert: ${resourceName}`),
    lines: [
      texts[by],
      ...(comment ? [pick(lang, `Comment: ${comment}`, `Kommentar: ${comment}`)] : []),
      ...(pending
        ? [pick(lang, 'The booking still waits for approval.', 'Die Reservierung wartet weiterhin auf Genehmigung.')]
        : []),
    ],
    path: ROUTES.reservation(r.id),
  };
}

/** Managers: the holder asks for a new time. */
export function changeRequested(
  m: MessageContext,
  r: ReservationRow,
  change: ChangeRequestRow,
  holderName: string,
): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: {
      template: 'change-requested',
      variables: { ...bookingVariables(m, r), holder: { name: holderName }, change: { when: when(m, change) } },
    },
    title: pick(lang, `Change request for ${resourceName}`, `Änderungsanfrage für ${resourceName}`),
    lines: [
      pick(
        lang,
        `${holderName} would like to change the booking of ${resourceName}. Requested time: ${when(m, change)}. Current time: ${when(m, r)}. Please approve or reject the change.`,
        `${holderName} möchte die Reservierung von ${resourceName} ändern. Gewünschte Zeit: ${when(m, change)}. Aktuelle Zeit: ${when(m, r)}. Bitte genehmigen Sie die Änderung oder lehnen Sie sie ab.`,
      ),
      ...(r.note ? [pick(lang, `Note: ${r.note}`, `Hinweis: ${r.note}`)] : []),
    ],
    path: ROUTES.manage,
  };
}

export type ChangeRefusal = 'rejected' | 'expired' | 'capacity' | 'disabled';

/** Holder: the requested new time did not come about; the booking keeps its time. */
export function changeRefused(
  m: MessageContext,
  r: ReservationRow,
  change: ChangeRequestRow,
  cause: ChangeRefusal,
  reason: string | null,
): NoticeText {
  const { lang, resourceName } = m;
  const texts: Record<ChangeRefusal, string> = {
    rejected: pick(
      lang,
      `The new time for your booking of ${resourceName} (${when(m, change)}) was rejected.`,
      `Die neue Zeit für Ihre Reservierung von ${resourceName} (${when(m, change)}) wurde abgelehnt.`,
    ),
    expired: pick(
      lang,
      `Nobody decided on the new time for your booking of ${resourceName} (${when(m, change)}) in time, so the request has expired.`,
      `Über die neue Zeit für Ihre Reservierung von ${resourceName} (${when(m, change)}) wurde nicht rechtzeitig entschieden, daher ist die Anfrage abgelaufen.`,
    ),
    capacity: pick(
      lang,
      `${resourceName} now allows fewer parallel bookings, so the new time you asked for (${when(m, change)}) is no longer free.`,
      `Für ${resourceName} sind jetzt weniger parallele Buchungen möglich, daher ist die gewünschte neue Zeit (${when(m, change)}) nicht mehr frei.`,
    ),
    disabled: pick(
      lang,
      `Reservations were switched off for ${resourceName}, so the new time you asked for (${when(m, change)}) is no longer possible.`,
      `Reservierungen wurden für ${resourceName} abgeschaltet, daher ist die gewünschte neue Zeit (${when(m, change)}) nicht mehr möglich.`,
    ),
  };
  return {
    email: {
      template: 'change-refused',
      variables: {
        ...bookingVariables(m, r),
        change: {
          when: when(m, change),
          rejected: cause === 'rejected',
          expired: cause === 'expired',
          capacity: cause === 'capacity',
          disabled: cause === 'disabled',
          reason: reason ?? '',
        },
      },
    },
    title: pick(lang, `New time not accepted: ${resourceName}`, `Neue Zeit nicht übernommen: ${resourceName}`),
    lines: [
      texts[cause],
      ...(reason ? [pick(lang, `Reason: ${reason}`, `Grund: ${reason}`)] : []),
      pick(
        lang,
        `Your booking stays as it was: ${when(m, r)}.`,
        `Ihre Reservierung bleibt wie sie war: ${when(m, r)}.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
    severity: 'warning',
  };
}

/** Holder: maintenance overlaps the requested new time. A warning only: the request can still be approved. */
export function maintenanceInRequest(
  m: MessageContext,
  r: ReservationRow,
  change: ChangeRequestRow,
  window: MaintenanceSpan,
): NoticeText {
  const { lang, resourceName } = m;
  const start = formatDateTime(window.startTime, m);
  const end = window.endTime ? formatDateTime(window.endTime, m) : '';
  const until = end
    ? pick(lang, ` until ${end}`, ` bis ${end}`)
    : pick(lang, ' (no end announced yet)', ' (noch ohne angekündigtes Ende)');
  return {
    email: {
      template: 'maintenance-change-request',
      variables: {
        ...bookingVariables(m, r),
        change: { when: when(m, change) },
        maintenance: { start, end, hasEnd: !!end },
      },
    },
    title: pick(
      lang,
      `Maintenance at the requested time: ${resourceName}`,
      `Wartung zur gewünschten neuen Zeit: ${resourceName}`,
    ),
    lines: [
      pick(
        lang,
        `${resourceName} is in maintenance from ${start}${until}. The new time you asked for (${when(m, change)}) overlaps it. The request can still be approved, but the machine may not be usable then.`,
        `${resourceName} befindet sich ab ${start}${until} in Wartung. Die gewünschte neue Zeit (${when(m, change)}) überschneidet sich damit. Die Anfrage kann trotzdem genehmigt werden, die Maschine ist dann aber möglicherweise nicht nutzbar.`,
      ),
      pick(
        lang,
        `Your booking stays as it was: ${when(m, r)}.`,
        `Ihre Reservierung bleibt wie sie war: ${when(m, r)}.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
    severity: 'warning',
  };
}

/** Holder: cancelled with their own account, on the web or with their card at a reader. */
export function cancelledByHolder(m: MessageContext, r: ReservationRow): NoticeText {
  const { lang, resourceName } = m;
  return {
    email: { template: 'cancelled-by-holder', variables: bookingVariables(m, r) },
    title: pick(lang, `Booking cancelled: ${resourceName}`, `Reservierung storniert: ${resourceName}`),
    lines: [
      pick(
        lang,
        `You cancelled your booking of ${resourceName} (${when(m, r)}).`,
        `Sie haben Ihre Reservierung von ${resourceName} (${when(m, r)}) storniert.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
  };
}

/** Holder: ended their own running booking early. */
export function endedByHolder(m: MessageContext, r: ReservationRow): NoticeText {
  const { lang, resourceName } = m;
  const end = formatTime(r.endTime, m);
  return {
    email: { template: 'ended-by-holder', variables: bookingVariables(m, r) },
    title: pick(lang, `Booking ended: ${resourceName}`, `Reservierung beendet: ${resourceName}`),
    lines: [
      pick(
        lang,
        `You ended your booking of ${resourceName} at ${end}. The rest of the time is free again.`,
        `Sie haben Ihre Reservierung von ${resourceName} um ${end} beendet. Die restliche Zeit ist wieder frei.`,
      ),
    ],
    path: ROUTES.reservation(r.id),
  };
}
