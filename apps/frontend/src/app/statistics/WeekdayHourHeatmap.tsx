import { EmptyState, useDateTimeLocale, useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { WeekdayHourStatisticsDto } from '@attraccess/react-query-client';
import { Fragment, useMemo } from 'react';
import de from './de.json';
import en from './en.json';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** 1 January 2024 was a Monday. */
const weekdayDate = (weekday: number) => new Date(Date.UTC(2024, 0, weekday));

/** When sessions start: one row per weekday, one column per hour, darker means more. */
export function WeekdayHourHeatmap({ entries }: Readonly<{ entries: WeekdayHourStatisticsDto[] }>) {
  const { t } = useTranslations({ de, en });
  const locale = useDateTimeLocale();
  const formatNumber = useNumberFormatter();
  const weekdayName = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    return (weekday: number) => format.format(weekdayDate(weekday));
  }, [locale]);
  const sessions = new Map(entries.map((entry) => [entry.weekday * 24 + entry.hour, entry.sessions]));
  const most = Math.max(0, ...entries.map((entry) => entry.sessions));

  if (most === 0) return <EmptyState message={t('empty')} />;

  return (
    <div className="overflow-x-auto">
      <div
        className="grid min-w-[540px] gap-0.5 text-xs text-muted"
        style={{ gridTemplateColumns: '2.5rem repeat(24, minmax(0, 1fr))' }}
        role="img"
        aria-label={t('heatmap.title')}
      >
        {WEEKDAYS.map((weekday) => (
          <Fragment key={weekday}>
            <span className="self-center">{weekdayName(weekday)}</span>
            {HOURS.map((hour) => {
              const count = sessions.get(weekday * 24 + hour) ?? 0;
              // From 15 %, so a single session stays visible next to an empty hour.
              const strength = count === 0 ? 0 : 15 + (count / most) * 85;
              return (
                <div
                  key={hour}
                  className="h-7 rounded-sm bg-surface-secondary"
                  style={
                    count === 0
                      ? undefined
                      : { backgroundColor: `color-mix(in oklab, var(--chart-minutes) ${strength}%, var(--surface))` }
                  }
                  title={`${weekdayName(weekday)} ${hour}:00 – ${t('sessionCount', { count, formattedCount: formatNumber(count) })}`}
                />
              );
            })}
          </Fragment>
        ))}
        <span />
        {HOURS.map((hour) => (
          <span key={hour} className="text-center">
            {hour % 3 === 0 ? hour : ''}
          </span>
        ))}
      </div>
    </div>
  );
}
