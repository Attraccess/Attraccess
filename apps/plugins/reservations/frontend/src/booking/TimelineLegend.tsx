import { useReservationsTranslations } from '../i18n';
import type { SegmentKind } from '../lib/types';
import { SEGMENT_CLASS } from './segmentClass';

const ORDER: SegmentKind[] = ['free', 'reserved', 'maintenance', 'own', 'unavailable'];

interface Props {
  /** The kinds of time that appear on the day. */
  kinds: Set<SegmentKind>;
  /** Whether the dashed current time is on the day. */
  showsCurrent: boolean;
  /** A booking changes: the selected time is its new one. */
  changing: boolean;
}

/** What the colours of the day timeline mean; names only what is on the day. */
export function TimelineLegend({ kinds, showsCurrent, changing }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  return (
    <div
      className="rv:flex rv:flex-wrap rv:gap-x-3 rv:gap-y-1 rv:text-xs rv:text-muted"
      data-cy="reservations-booking-legend"
    >
      <LegendItem
        className="rv:bg-accent"
        label={t(changing ? 'booking.segment.newTime' : 'booking.segment.selected')}
      />
      {showsCurrent && (
        <LegendItem
          className="rv:border rv:border-dashed rv:border-foreground"
          label={t('booking.segment.currentTime')}
        />
      )}
      {ORDER.filter((kind) => kinds.has(kind)).map((kind) => (
        <LegendItem key={kind} className={SEGMENT_CLASS[kind]} label={t(`booking.segment.${kind}`)} />
      ))}
    </div>
  );
}

function LegendItem({ className, label }: Readonly<{ className: string; label: string }>) {
  return (
    <span className="rv:flex rv:items-center rv:gap-1">
      <i className={`rv:size-3 rv:rounded-sm ${className}`} aria-hidden="true" />
      {label}
    </span>
  );
}
