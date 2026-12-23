import { StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useMemo, useState } from 'react';
import { useReservationsTranslations } from '../i18n';
import { spanFrom, startOptions, type WantedTime } from '../lib/bookingTime';
import type { TimeSpan } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { LoadError } from '../shared/LoadError';
import { SelectField } from '../shared/SelectField';
import { DayPicker } from './DayPicker';
import { DayTimeline } from './DayTimeline';
import type { ChosenTime } from './useChosenTime';

interface Props {
  resourceId: number;
  reservationId?: number;
  durationMinutes: number;
  timezone: string;
  today: string;
  lastDay: string;
  wanted: WantedTime;
  chosen: ChosenTime;
  /** The time that would be booked. Usually `chosen.span`; the booking's own time until somebody changes it. */
  span: TimeSpan | null;
  /** The time the booking has now, while it changes. */
  current?: TimeSpan;
  onChange: (wanted: WantedTime) => void;
}

/** Free choice of day and start, for the duration chosen before. */
export function TimePicker(props: Readonly<Props>) {
  const { resourceId, reservationId, durationMinutes, timezone, wanted, chosen, span, current, onChange } = props;
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const { day, isLoading } = chosen;
  const starts = useMemo(
    () => startOptions(day?.starts ?? [], timezone, format.locale),
    [day?.starts, timezone, format.locale],
  );
  const pick = (startTime: string) => onChange({ date: wanted.date, near: format.timeKey(startTime), startTime });
  const full = day !== undefined && !isLoading && day.starts.length === 0;
  /** The start somebody drags along the bar, shown before it is picked. */
  const [preview, setPreview] = useState<string | null>(null);
  const shown = preview && day ? spanFrom(preview, day.durationMinutes) : span;

  return (
    <div className="rv:flex rv:flex-col rv:gap-3" data-cy="reservations-time-picker">
      <DayPicker
        resourceId={resourceId}
        reservationId={reservationId}
        durationMinutes={durationMinutes}
        timezone={timezone}
        today={day?.today ?? props.today}
        lastDay={day?.lastDay ?? props.lastDay}
        value={wanted.date}
        previousDay={day?.previousDay}
        nextDay={day?.nextDay}
        isLoading={isLoading}
        onChange={(date) => onChange({ date, near: wanted.near })}
      />
      {chosen.error !== undefined ? (
        <LoadError title={t('booking.dayFailed')} error={chosen.error} onRetry={chosen.retry} />
      ) : !day ? (
        <TableDataLoadingIndicator label={t('common.loading')} />
      ) : (
        <div
          className={`rv:flex rv:flex-col rv:gap-3 ${isLoading ? 'rv:pointer-events-none rv:opacity-50' : ''}`}
          aria-busy={isLoading}
        >
          <DayTimeline
            day={day}
            timezone={timezone}
            span={isLoading ? null : span}
            current={current}
            onPick={isLoading ? undefined : pick}
            onPreview={setPreview}
          />
          {full ? (
            <StatusAlert status="warning">
              {t('booking.dayFull', { duration: format.duration(day.durationMinutes) })}
            </StatusAlert>
          ) : (
            <SelectField
              label={t('booking.start')}
              value={(!isLoading && span?.startTime) || ''}
              onChange={pick}
              options={starts}
              isDisabled={isLoading}
              data-cy="reservations-booking-start"
            />
          )}
        </div>
      )}
      {/* The line shows a drag's preview too; only the time picked is announced, not every step of a drag. */}
      <p className="rv:text-sm rv:font-medium" aria-hidden data-cy="reservations-booking-chosen">
        {shown && !isLoading ? format.span(shown.startTime, shown.endTime) : ''}
      </p>
      <p className="rv:sr-only" aria-live="polite" data-cy="reservations-booking-chosen-announced">
        {span && !isLoading ? format.span(span.startTime, span.endTime) : ''}
      </p>
    </div>
  );
}
