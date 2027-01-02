import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { DateValue, ListBox, RangeValue } from '@heroui/react';
import { getLocalTimeZone } from '@internationalized/date';
import { CustomRangeCalendar } from '../csv-export/date-range-section/custom-range-calendar';
import { STATISTICS_PERIODS, StatisticsPeriod } from './statisticsPeriod';
import de from './de.json';
import en from './en.json';

interface PeriodPanelProps {
  period: StatisticsPeriod;
  range: RangeValue<DateValue>;
  onPeriodChange: (period: StatisticsPeriod) => void;
  onRangeChange: (range: RangeValue<DateValue>) => void;
}

/** The named time ranges, the days of the chosen one, and a calendar for a custom one. */
export function PeriodPanel({ period, range, onPeriodChange, onRangeChange }: Readonly<PeriodPanelProps>) {
  const { t } = useTranslations({ de, en });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const day = (value: DateValue) => String(formatDate(value.toDate(getLocalTimeZone())));

  return (
    <div className="flex flex-col items-center gap-2">
      <ListBox
        aria-label={t('period.label')}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[period]}
        onSelectionChange={(keys) => {
          const [next] = keys === 'all' ? [] : [...keys];
          if (next && next !== period) onPeriodChange(next as StatisticsPeriod);
        }}
        data-cy="statistics-period"
      >
        {STATISTICS_PERIODS.map((key) => (
          <ListBox.Item key={key} id={key} textValue={t(`period.${key}`)}>
            {t(`period.${key}`)}
            <ListBox.ItemIndicator />
          </ListBox.Item>
        ))}
      </ListBox>
      <p className="text-sm text-muted" data-cy="statistics-range">
        {day(range.start)} – {day(range.end)}
      </p>
      {period === 'custom' && (
        <CustomRangeCalendar
          range={range}
          onRangeChange={onRangeChange}
          label={t('period.label')}
          dataCy="statistics-range-calendar"
        />
      )}
    </div>
  );
}
