import { Button } from '@attraccess/plugins-frontend-ui';
import { ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useReservationsTranslations } from '../i18n';
import { useAvailability } from '../lib/queries';
import { addLocalDays, localDateOf, startOfLocalDay, type LocalDate } from '../lib/time';
import type { Availability } from '../lib/types';
import { WEEK_DAYS } from '../lib/useAvailabilityAhead';
import { LoadError } from '../shared/LoadError';
import { TimezoneHint } from '../shared/TimezoneHint';
import { AvailabilityTimeline } from './AvailabilityTimeline';

type View = 'day' | 'week';

interface Props {
  resourceId: number;
  /** What the section already knows: the zone, the manager flag and what shows while the range loads. */
  availability: Availability;
}

/** The full timeline with a day and a week view and arrows. It lives in the "Show week" drawer. */
export function WeekView({ resourceId, availability: known }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const [view, setView] = useState<View>('week');
  const [offset, setOffset] = useState(0);
  const zone = known.timezone;
  const span = view === 'week' ? WEEK_DAYS : 1;
  const today = localDateOf(new Date(), zone);
  const first = addLocalDays(today, offset * span);
  const days: LocalDate[] = Array.from({ length: span }, (_, index) => addLocalDays(first, index));
  const query = useAvailability(
    resourceId,
    startOfLocalDay(first, zone),
    startOfLocalDay(addLocalDays(first, span), zone),
    true,
    true,
  );
  const availability = query.data ?? known;
  // While the next range loads the old entries stay on screen, so the old day headings stay with them.
  const shownDays = useRef(days);
  if (!query.isPlaceholderData) shownDays.current = days;

  return (
    <div className="rv:flex rv:flex-col rv:gap-4" data-cy="reservations-week">
      <TimezoneHint timezone={zone} />
      {known.isManager && <p className="rv:text-xs rv:text-muted">{t('card.managerHint')}</p>}
      <div className="rv:flex rv:flex-wrap rv:items-center rv:gap-2">
        <ToggleButtonGroup
          aria-label={t('card.view')}
          size="sm"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[view]}
          onSelectionChange={(keys) => {
            setView(keys.has('day') ? 'day' : 'week');
            setOffset(0);
          }}
          data-cy="reservations-view"
        >
          <ToggleButton id="day">{t('card.day')}</ToggleButton>
          <ToggleButton id="week">{t('card.week')}</ToggleButton>
        </ToggleButtonGroup>
        <Button
          size="sm"
          variant="tertiary"
          isIconOnly
          isDisabled={offset <= 0}
          onPress={() => setOffset(offset - 1)}
          aria-label={t('card.previous')}
        >
          <ChevronLeftIcon className="rv:w-4 rv:h-4" />
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          isIconOnly
          onPress={() => setOffset(offset + 1)}
          aria-label={t('card.nextRange')}
        >
          <ChevronRightIcon className="rv:w-4 rv:h-4" />
        </Button>
      </div>
      {query.isError ? (
        <LoadError
          title={t('card.loadFailed')}
          error={query.error}
          onRetry={() => void query.refetch()}
          data-cy="reservations-load-error"
        />
      ) : (
        <div className={query.isPlaceholderData ? 'rv:opacity-50' : undefined} aria-busy={query.isPlaceholderData}>
          <AvailabilityTimeline availability={availability} days={query.isPlaceholderData ? shownDays.current : days} />
        </div>
      )}
    </div>
  );
}
