// Date range section for CSV export — preset chips, calendar, summary pill
// FEATURE: CSV export — step 1 of new export flow
import { Card, DateValue, RangeValue } from '@heroui/react';
import { CalendarRangeIcon } from 'lucide-react';
import { CustomRangeCalendar } from './custom-range-calendar';
import { PresetChips } from './preset-chips';
import { SelectedRangePill } from './selected-range-pill';
import { Preset } from './compute-range';

interface Props {
  preset: Preset;
  range: RangeValue<DateValue> | null;
  onPresetChange: (preset: Preset) => void;
  onRangeChange: (range: RangeValue<DateValue>) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export function DateRangeSection(props: Props) {
  const { preset, range, onPresetChange, onRangeChange, t } = props;

  return (
    <Card>
      <Card.Header className="flex flex-col gap-1">
        <Card.Title className="flex items-center gap-2 text-base">
          <span className="flex items-center justify-center size-7 rounded-full bg-accent-soft text-accent-soft-foreground text-xs font-semibold">
            1
          </span>
          <CalendarRangeIcon className="size-4 text-muted" />
          {t('steps.range.title')}
        </Card.Title>
        <Card.Description>{t('steps.range.description')}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PresetChips value={preset} onChange={onPresetChange} t={t} />
          <SelectedRangePill
            range={range}
            emptyLabel={t('range.empty')}
            summaryLabel={({ start, end, days }) => t('range.summary', { start, end, count: days })}
          />
        </div>

        {preset === 'custom' && (
          <div className="border-t border-border pt-4">
            <CustomRangeCalendar
              range={range}
              onRangeChange={onRangeChange}
              label={t('rangeCalendar.label')}
              dataCy="csv-export-range-calendar"
            />
          </div>
        )}
      </Card.Content>
    </Card>
  );
}
