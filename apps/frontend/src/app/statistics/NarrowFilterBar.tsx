import { Button, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import { cn, DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading } from '@heroui/react';
import { CalendarIcon, ChevronDownIcon, SlidersHorizontalIcon } from 'lucide-react';
import { ReactNode, useState } from 'react';
import de from './de.json';
import en from './en.json';

interface NarrowFilterBarProps {
  periodText: string;
  periodLabel: string;
  isPeriodSet: boolean;
  isCustomPeriod: boolean;
  periodPanel: ReactNode;
  /** How many filters besides the time range are set. */
  setCount: number;
  /** What those filters are set to. */
  summary: string;
  /** Every filter besides the time range. */
  filterPanel: ReactNode;
  hiddenNamesMark: ReactNode;
  reset: ReactNode;
  savedViews: ReactNode;
}

const isSetClass = 'font-semibold ring-1 ring-accent';

/** The filter bar where its buttons do not fit side by side: the filters are in sheets. */
export function NarrowFilterBar(props: Readonly<NarrowFilterBarProps>) {
  const { t } = useTranslations({ de, en });
  const { setCount, summary } = props;
  const [sheet, setSheet] = useState<'period' | 'filters' | null>(null);

  return (
    <>
      <div className="flex items-center gap-2" data-cy="statistics-filter-bar">
        <Button
          variant={props.isPeriodSet ? 'secondary' : 'outline'}
          className={cn('min-w-0 shrink px-2 [&>span]:min-w-0', props.isPeriodSet && isSetClass)}
          aria-label={props.periodLabel}
          onPress={() => setSheet('period')}
          data-cy="statistics-period-button"
        >
          {/* The days of a custom range need all the room there is. */}
          {!props.isCustomPeriod && <CalendarIcon className="size-4 shrink-0" aria-hidden />}
          <span className="truncate">{props.periodText}</span>
          {!props.isCustomPeriod && <ChevronDownIcon className="size-4 shrink-0" aria-hidden />}
        </Button>
        <Button
          variant={setCount > 0 ? 'secondary' : 'outline'}
          className={cn('shrink-0 px-3', setCount > 0 && isSetClass)}
          onPress={() => setSheet('filters')}
          data-cy="statistics-filters-button"
        >
          <SlidersHorizontalIcon className="size-4" aria-hidden />
          {setCount > 0 ? t('filtersCount', { count: setCount }) : t('filters')}
          {props.hiddenNamesMark}
        </Button>
        <div className="ml-auto flex shrink-0">{props.savedViews}</div>
      </div>
      {summary && (
        <p className="truncate text-sm text-muted" data-cy="statistics-filter-summary">
          {summary}
        </p>
      )}
      <StandardDrawer isOpen={sheet === 'period'} onOpenChange={(open) => !open && setSheet(null)}>
        <DrawerHeader>
          <DrawerHeading>{t('period.label')}</DrawerHeading>
        </DrawerHeader>
        <DrawerBody>{props.periodPanel}</DrawerBody>
        <DrawerFooter>
          <Button fullWidth onPress={() => setSheet(null)}>
            {t('done')}
          </Button>
        </DrawerFooter>
      </StandardDrawer>
      <StandardDrawer isOpen={sheet === 'filters'} onOpenChange={(open) => !open && setSheet(null)}>
        <DrawerHeader className="flex-row items-center justify-between gap-2">
          <DrawerHeading>{t('filters')}</DrawerHeading>
          {props.reset}
        </DrawerHeader>
        <DrawerBody className="flex flex-col gap-4">{props.filterPanel}</DrawerBody>
        <DrawerFooter>
          <Button fullWidth onPress={() => setSheet(null)} data-cy="statistics-filters-done">
            {t('done')}
          </Button>
        </DrawerFooter>
      </StandardDrawer>
    </>
  );
}
