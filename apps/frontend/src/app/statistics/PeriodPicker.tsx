import { DateValue, RangeValue } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ReactNode } from 'react';
import { Select } from '../../components/select';
import { CustomRangeCalendar } from '../csv-export/date-range-section/custom-range-calendar';
import { SelectedRangePill } from '../csv-export/date-range-section/selected-range-pill';
import { STATISTICS_PERIODS, StatisticsPeriod } from './statisticsPeriod';
import de from './de.json';
import en from './en.json';

interface PeriodPickerProps {
  period: StatisticsPeriod;
  range: RangeValue<DateValue>;
  onPeriodChange: (period: StatisticsPeriod) => void;
  onRangeChange: (range: RangeValue<DateValue>) => void;
  /** More controls in the same row. */
  children?: ReactNode;
}

export function PeriodPicker({ period, range, onPeriodChange, onRangeChange, children }: Readonly<PeriodPickerProps>) {
  const { t } = useTranslations({ de, en });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <Select
          label={t('period.label')}
          value={period}
          onChange={(key) => onPeriodChange(key as StatisticsPeriod)}
          items={STATISTICS_PERIODS.map((key) => ({ key, label: t(`period.${key}`) }))}
          className="w-full sm:w-56"
          data-cy="statistics-period"
        />
        {children}
        <div className="flex h-9 items-center">
          <SelectedRangePill
            range={range}
            emptyLabel=""
            summaryLabel={({ start, end }) => `${start} – ${end}`}
            dataCy="statistics-range"
          />
        </div>
      </div>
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
