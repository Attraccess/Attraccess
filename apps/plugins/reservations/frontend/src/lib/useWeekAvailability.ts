import { useEffect } from 'react';
import { useAvailability } from './queries';
import { addLocalDays, localDateOf, startOfLocalDay } from './time';
import { useAvailabilityZone } from './useAvailabilityZone';

/**
 * The seven days from today in the plugin timezone: the same query as the card's default view, so
 * the section summary, the keep-or-free question and the open card share one request.
 */
export function useWeekAvailability(resourceId: number) {
  const [zone, learnZone] = useAvailabilityZone();
  const today = localDateOf(new Date(), zone);
  const from = startOfLocalDay(today, zone);
  const to = startOfLocalDay(addLocalDays(today, 7), zone);
  const query = useAvailability(resourceId, from, to, true, true);
  // The previous answer stays while the range moves, but never one of another resource.
  const availability = query.data?.resourceId === resourceId ? query.data : undefined;
  const reported = availability?.timezone;
  useEffect(() => {
    if (reported) learnZone(reported);
  }, [reported, learnZone]);
  return { query, availability, to };
}
