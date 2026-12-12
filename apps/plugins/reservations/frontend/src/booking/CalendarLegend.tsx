import { useReservationsTranslations } from '../i18n';

/** Explains the marks. The days point to the entries by id, so their marks are spoken as well. */
export function CalendarLegend({ id }: Readonly<{ id: string }>) {
  const { t } = useReservationsTranslations();
  return (
    <div className="rv:flex rv:flex-wrap rv:justify-center rv:gap-x-3 rv:gap-y-1 rv:text-xs rv:text-muted">
      <span className="rv:flex rv:items-center rv:gap-1">
        <i className="rv:h-1 rv:w-3 rv:rounded-xs rv:bg-success" aria-hidden="true" />
        <span id={`${id}-mostly`}>{t('booking.mark.mostly')}</span>
      </span>
      <span className="rv:flex rv:items-center rv:gap-1">
        <i className="rv:h-1 rv:w-3 rv:rounded-xs rv:bg-warning" aria-hidden="true" />
        <span id={`${id}-some`}>{t('booking.mark.some')}</span>
      </span>
      <span className="rv:flex rv:items-center rv:gap-1">
        <i className="rv:size-3 rv:rounded-full rv:ring-2 rv:ring-accent rv:ring-inset" aria-hidden="true" />
        {t('booking.today')}
      </span>
      <span>{t('booking.mark.none')}</span>
    </div>
  );
}
