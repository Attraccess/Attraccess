import { useReservationsTranslations } from '../i18n';
import { upcomingOf, type UpcomingEntry } from '../lib/upcoming';
import type { Availability } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { useNowAtBoundaries } from '../lib/useNowAtBoundaries';
import { StatusChip } from '../shared/StatusChip';

/** How many entries the compact section lists. */
export const NEXT_COUNT = 3;

/** The next few bookings and maintenance windows of the machine, from now to the end of the loaded week. */
export function NextOnMachine({ availability }: Readonly<{ availability: Availability }>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(availability.timezone);
  const edges = [...availability.reservations, ...availability.maintenance].flatMap((entry) => [
    new Date(entry.startTime).getTime(),
    ...(entry.endTime ? [new Date(entry.endTime).getTime()] : []),
  ]);
  const now = useNowAtBoundaries(edges);
  const entries = upcomingOf(availability, now, NEXT_COUNT);

  const when = ({ start, end }: UpcomingEntry) =>
    end === null
      ? `${format.dayTime(new Date(start))} – ${t('card.openEnd')}`
      : format.span(new Date(start).toISOString(), new Date(end).toISOString());

  return (
    <section className="rv:flex rv:flex-col rv:gap-1" data-cy="reservations-next">
      <h4 className="rv:text-sm rv:font-semibold">{t('card.nextOnMachine')}</h4>
      {entries.length === 0 ? (
        <p className="rv:text-sm rv:text-muted" data-cy="reservations-next-empty">
          {t('card.nothingComing')}
        </p>
      ) : (
        <ul className="rv:flex rv:flex-col rv:divide-y rv:divide-separator">
          {entries.map((entry) => (
            <li key={entry.key} className="rv:flex rv:flex-col rv:gap-0.5 rv:py-2 rv:text-sm">
              <span className="rv:tabular-nums">{when(entry)}</span>
              <span className="rv:flex rv:flex-wrap rv:items-center rv:gap-2 rv:text-muted">
                {entry.kind === 'maintenance' ? t('card.maintenance') : holderOf(entry, t)}
                {entry.reservation?.status === 'pending' && <StatusChip status="pending" />}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const holderOf = ({ reservation }: UpcomingEntry, t: (key: string) => string): string =>
  reservation?.mine ? t('card.yours') : (reservation?.userName ?? t('card.reserved'));
