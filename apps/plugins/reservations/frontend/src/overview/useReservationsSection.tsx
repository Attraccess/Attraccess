import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { CalendarCheckIcon } from 'lucide-react';
import { useReservationsTranslations } from '../i18n';
import { useFormatters } from '../lib/useFormatters';
import { useNowAtBoundaries } from '../lib/useNowAtBoundaries';
import { useAvailabilityAhead, WEEK_DAYS } from '../lib/useAvailabilityAhead';
import { describeBookings, spansOf } from './describeBookings';

/**
 * What the `resource.overview` section reports while its card is closed. Hidden for resources
 * without reservations; a failed first load stays visible so the card's Retry can be reached.
 */
export function useReservationsSection(resourceId: number): ResourceSectionState {
  const { t } = useReservationsTranslations();
  const { query, availability, to } = useAvailabilityAhead(resourceId, WEEK_DAYS);
  const format = useFormatters(availability?.timezone);
  const spans = spansOf(availability?.reservations ?? [], to);
  const now = useNowAtBoundaries(spans.flatMap((span) => [span.start, span.end]));

  if (!availability) {
    // A retry after a failure must not turn the section back into a loading one.
    if (query.errorUpdatedAt === 0) return { isLoading: true };
    return { summary: { value: t('card.loadFailed'), tone: 'warning' } };
  }
  if (!availability.enabled) return { isEmpty: true };

  const { summary, fact } = describeBookings(spans, now, format, t);
  return { summary, fact: fact && { ...fact, icon: <CalendarCheckIcon className="rv:size-3.5" /> } };
}
