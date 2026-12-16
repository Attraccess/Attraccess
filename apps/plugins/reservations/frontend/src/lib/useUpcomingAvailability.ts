import { useEffect } from 'react';
import { useAvailability } from './queries';
import { addLocalDays, localDateOf, startOfLocalDay } from './time';
import { useAvailabilityZone } from './useAvailabilityZone';

/** How far ahead "Next on this machine" looks. */
export const UPCOMING_DAYS = 30;

/** Bookings and maintenance from the start of today on, for the compact section. */
export function useUpcomingAvailability(resourceId: number) {
  const [zone, learnZone] = useAvailabilityZone();
  const today = localDateOf(new Date(), zone);
  const from = startOfLocalDay(today, zone);
  const to = startOfLocalDay(addLocalDays(today, UPCOMING_DAYS), zone);
  const query = useAvailability(resourceId, from, to, true, true);
  const availability = query.data?.resourceId === resourceId ? query.data : undefined;
  const reported = availability?.timezone;
  useEffect(() => {
    if (reported) learnZone(reported);
  }, [reported, learnZone]);
  return { query, availability };
}
