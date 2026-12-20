import { useMemo, type CSSProperties } from 'react';
import { useReservationsTranslations } from '../i18n';
import { spanFrom } from '../lib/bookingTime';
import { getWallClock } from '../lib/time';
import type { BookingDay, SegmentKind, TimeSpan } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { TimelineLegend } from './TimelineLegend';
import { SEGMENT_CLASS } from './segmentClass';
import { useBarDrag } from './useBarDrag';

const HOUR_MS = 3_600_000;
const QUARTER_MS = 900_000;
/** A label further right than this would be cut off. */
const LAST_LABEL_PERCENT = 88;

interface Props {
  day: BookingDay;
  timezone: string;
  /** The selected time. */
  span: TimeSpan | null;
  /** The time the booking has now, while it changes. */
  current?: TimeSpan;
  /** Sets the start to the free one closest to where somebody clicked or let go of a drag. Left out when the start is fixed. */
  onPick?: (startTime: string) => void;
  /** The start shown while somebody drags along the bar, `null` once the drag ends. */
  onPreview?: (startTime: string | null) => void;
}

/**
 * The day as a bar of free and taken times. Clicking it, or dragging along it, is an extra way to set the start:
 * keyboard and screen reader users have the list of start times next to it, so the bar is one labelled picture for them.
 */
export function DayTimeline({ day, timezone, span, current, onPick, onPreview }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const from = new Date(day.barStart).getTime();
  const to = new Date(day.barEnd).getTime();

  const place = (time: TimeSpan): CSSProperties | null => {
    const start = Math.max(new Date(time.startTime).getTime(), from);
    const end = Math.min(new Date(time.endTime).getTime(), to);
    if (end <= start) return null;
    return { left: `${((start - from) / (to - from)) * 100}%`, width: `${((end - start) / (to - from)) * 100}%` };
  };

  const ticks = useMemo(() => {
    const hours = (to - from) / HOUR_MS;
    const every = hours > 12 ? 6 : hours > 6 ? 3 : 1;
    const marks: { at: number; percent: number }[] = [];
    for (let at = Math.ceil(from / QUARTER_MS) * QUARTER_MS; at < to; at += QUARTER_MS) {
      const { hour, minute } = getWallClock(new Date(at), timezone);
      const percent = ((at - from) / (to - from)) * 100;
      if (minute === 0 && hour % every === 0 && percent <= LAST_LABEL_PERCENT) marks.push({ at, percent });
    }
    return marks;
  }, [from, to, timezone]);

  /** Clicking and dragging can only pick a start when the day has one. */
  const interactive = onPick !== undefined && day.starts.length > 0;
  const { preview, handlers } = useBarDrag({ day, from, to, selected: span?.startTime, onPick, onPreview });

  const spoken = day.segments
    .map((segment) => `${t(`booking.segment.${segment.kind}`)} ${format.times(segment.startTime, segment.endTime)}`)
    .join(', ');
  const kinds = new Set<SegmentKind>(day.segments.map(({ kind }) => kind));
  const currentPlace = current && place(current);
  const shown = preview ? spanFrom(preview, day.durationMinutes) : span;
  const selectedPlace = shown && place(shown);

  return (
    <div className="rv:flex rv:flex-col rv:gap-1" data-cy="reservations-booking-timeline">
      <div
        role="img"
        aria-label={t('booking.timelineLabel', { segments: spoken })}
        className={`rv:relative rv:h-12 rv:overflow-hidden rv:rounded-xl ${interactive ? 'rv:cursor-grab rv:touch-pan-y rv:touch-pinch-zoom rv:select-none rv:active:cursor-grabbing' : ''}`}
        {...handlers}
      >
        {day.segments.map((segment) => (
          <span
            key={segment.startTime}
            className={`rv:absolute rv:inset-y-0 ${SEGMENT_CLASS[segment.kind]}`}
            style={place(segment) ?? { display: 'none' }}
            data-kind={segment.kind}
          />
        ))}
        {selectedPlace && (
          <span
            className="rv:absolute rv:inset-y-1 rv:min-w-1 rv:rounded-lg rv:bg-accent"
            style={selectedPlace}
            data-cy="reservations-booking-timeline-selected"
          />
        )}
        {currentPlace && (
          <span
            className="rv:absolute rv:inset-y-0 rv:min-w-1 rv:rounded-lg rv:border-2 rv:border-dashed rv:border-foreground"
            style={currentPlace}
            data-cy="reservations-booking-timeline-current"
          />
        )}
      </div>
      <div className="rv:relative rv:h-4 rv:text-xs rv:text-muted rv:tabular-nums" aria-hidden="true">
        {ticks.map(({ at, percent }) => (
          <span key={at} className="rv:absolute rv:whitespace-nowrap" style={{ left: `${percent}%` }}>
            {format.time(new Date(at))}
          </span>
        ))}
      </div>
      <TimelineLegend kinds={kinds} showsCurrent={Boolean(currentPlace)} changing={current !== undefined} />
    </div>
  );
}
