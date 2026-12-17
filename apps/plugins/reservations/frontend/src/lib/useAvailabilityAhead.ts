import { useEffect } from 'react';
import { useAvailability } from './queries';
import { addLocalDays, localDateOf, startOfLocalDay } from './time';
import { useAvailabilityZone } from './useAvailabilityZone';

/** The week from today: the section summary, the keep-or-free question and the drawer's first week. */
export const WEEK_DAYS = 7;

/** How far ahead "Next on this machine" looks. */
export const UPCOMING_DAYS = 30;

/**
 * Bookings and maintenance from the start of today, `days` ahead, in the plugin timezone. Callers asking for the same
 * number of days share one request: the section summary and the keep-or-free question ask for the week, as does the
 * drawer's week view on its first page; the compact section asks for {@link UPCOMING_DAYS}.
 */
export function useAvailabilityAhead(resourceId: number, days: number) {
  const [zone, learnZone] = useAvailabilityZone();
  const today = localDateOf(new Date(), zone);
  const from = startOfLocalDay(today, zone);
  const to = startOfLocalDay(addLocalDays(today, days), zone);
  const query = useAvailability(resourceId, from, to, true, true);
  // The previous answer stays while the range moves, but never one of another resource.
  const availability = query.data?.resourceId === resourceId ? query.data : undefined;
  const reported = availability?.timezone;
  useEffect(() => {
    if (reported) learnZone(reported);
  }, [reported, learnZone]);
  return { query, availability, to };
}
