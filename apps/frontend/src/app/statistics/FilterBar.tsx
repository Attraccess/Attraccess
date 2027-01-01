import { Button, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import { cn, DateValue, DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading, RangeValue } from '@heroui/react';
import { CalendarIcon, ChevronDownIcon, EyeOffIcon, RotateCcwIcon, SlidersHorizontalIcon } from 'lucide-react';
import { ReactNode, RefObject, useState } from 'react';
import { FilterPopover } from './FilterPopover';
import { MoreFilters } from './MoreFilters';
import { PeopleFilter } from './PeopleFilter';
import { PeriodPanel } from './PeriodPanel';
import { ResourceFilter } from './ResourceFilter';
import { DEFAULT_PERIOD, StatisticsPeriod } from './statisticsPeriod';
import { usePeriodText } from './usePeriodText';
import { useSelectionNames } from './useSelectionNames';
import { BarLayout } from './useBarLayout';
import { SelectionChange } from './usePickerSearch';
import de from './de.json';
import en from './en.json';

interface FilterBarProps {
  layout: BarLayout;
  /** Where the bar is measured, and what gets the focus when a control disappears. */
  barRef: RefObject<HTMLDivElement | null>;
  period: StatisticsPeriod;
  range: RangeValue<DateValue>;
  onPeriodChange: (period: StatisticsPeriod) => void;
  onRangeChange: (range: RangeValue<DateValue>) => void;
  /** Undefined for viewers who only see their own figures. */
  people?: { userIds: number[]; ownId: number; onChange: SelectionChange };
  resourceIds: number[];
  knownResources?: { resourceId: number; resourceName: string }[];
  onResourcesChange: SelectionChange;
  groups: { id: number; name: string }[] | undefined;
  groupId: number | undefined;
  onGroupChange: (groupId: number | undefined, keptResourceIds: number[]) => void;
  maxHours: string | undefined;
  onMaxHoursChange: (hours: string | undefined) => void;
  hideNames: boolean;
  onHideNamesChange?: (hideNames: boolean) => void;
  /** Undefined while every filter is the standard. */
  onReset?: () => void;
  savedViews: ReactNode;
}

const isSetClass = 'font-semibold ring-1 ring-accent';

/** The filters in one line: a button each on wide screens, sheets on narrow ones. */
export function FilterBar(props: Readonly<FilterBarProps>) {
  const { t } = useTranslations({ de, en });
  const { layout, period, range, people, resourceIds, groups, groupId, maxHours, hideNames } = props;
  const [sheet, setSheet] = useState<'period' | 'filters' | null>(null);
  const textOfPeriod = usePeriodText();
  const isNarrow = layout === 'narrow';
  const names = useSelectionNames({
    userIds: people?.userIds ?? [],
    resourceIds,
    knownResources: props.knownResources,
    hideNames,
  });

  const periodText = textOfPeriod(period, range.start.toString(), range.end.toString());
  const periodLabel = `${t('period.label')}: ${periodText}`;
  const isPeriodSet = period !== DEFAULT_PERIOD;

  const changeGroup = (next: number | undefined) => {
    // The groups of a resource that is not loaded, or that the viewer may not list, are unknown. Keeping it can only
    // narrow the figures.
    const isOutside = (id: number) => {
      const resource = names.resources.data?.data.find((candidate) => candidate.id === id);
      return !!resource && !resource.groups?.some((group) => group.id === next);
    };
    props.onGroupChange(next, next === undefined ? resourceIds : resourceIds.filter((id) => !isOutside(id)));
  };

  const periodPanel = (
    <PeriodPanel
      period={period}
      range={range}
      onPeriodChange={props.onPeriodChange}
      onRangeChange={props.onRangeChange}
    />
  );
  const moreFilters = (
    <MoreFilters
      groups={groups}
      groupId={groupId}
      onGroupChange={changeGroup}
      // Which of the selected resources the new group has is only known once they are loaded.
      isGroupDisabled={resourceIds.length > 0 && names.resources.isLoading}
      maxHours={maxHours}
      onMaxHoursChange={props.onMaxHoursChange}
      hideNames={hideNames}
      onHideNamesChange={props.onHideNamesChange}
    />
  );
  const peopleFilter = (isCompact: boolean) =>
    people && <PeopleFilter {...people} hideNames={hideNames} isCompact={isCompact} />;
  const resourceFilter = (isCompact: boolean) => (
    <ResourceFilter
      resourceIds={resourceIds}
      knownResources={props.knownResources}
      groupId={groupId}
      onChange={props.onResourcesChange}
      isCompact={isCompact}
    />
  );
  const reset = props.onReset && (
    <Button
      variant="ghost"
      className="shrink-0"
      isIconOnly={layout === 'tight'}
      aria-label={t('reset')}
      onPress={props.onReset}
      data-cy="statistics-reset"
    >
      {layout === 'tight' ? <RotateCcwIcon className="size-4" aria-hidden /> : t('reset')}
    </Button>
  );
  const hiddenNamesMark = hideNames && (
    <>
      <EyeOffIcon className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">{t('namesHidden')}</span>
    </>
  );

  const moreCount = (groupId === undefined ? 0 : 1) + (maxHours === undefined ? 0 : 1);
  // On narrow screens everything but the time range is behind one button.
  const setCount = moreCount + ((people?.userIds.length ?? 0) > 0 ? 1 : 0) + (resourceIds.length > 0 ? 1 : 0);
  const groupName = groups?.find((group) => group.id === groupId)?.name ?? t('group.unknown', { id: groupId });
  const summary = [
    people && people.userIds.length > 0 && names.peopleSummary(people.userIds),
    resourceIds.length > 0 && names.resourceSummary(resourceIds),
    groupId !== undefined && groupName,
    maxHours !== undefined && t('maxHours.short', { hours: maxHours }),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      ref={props.barRef}
      role="group"
      aria-label={t('filters')}
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-2 outline-none"
    >
      {isNarrow ? (
        <>
          <div className="flex items-center gap-2" data-cy="statistics-filter-bar">
            <Button
              variant={isPeriodSet ? 'secondary' : 'outline'}
              className={cn('min-w-0 shrink px-2 [&>span]:min-w-0', isPeriodSet && isSetClass)}
              aria-label={periodLabel}
              onPress={() => setSheet('period')}
              data-cy="statistics-period-button"
            >
              {/* The days of a custom range need all the room there is. */}
              {period !== 'custom' && <CalendarIcon className="size-4 shrink-0" aria-hidden />}
              <span className="truncate">{periodText}</span>
              {period !== 'custom' && <ChevronDownIcon className="size-4 shrink-0" aria-hidden />}
            </Button>
            <Button
              variant={setCount > 0 ? 'secondary' : 'outline'}
              className={cn('shrink-0 px-3', setCount > 0 && isSetClass)}
              onPress={() => setSheet('filters')}
              data-cy="statistics-filters-button"
            >
              <SlidersHorizontalIcon className="size-4" aria-hidden />
              {setCount > 0 ? t('filtersCount', { count: setCount }) : t('filters')}
              {hiddenNamesMark}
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
            <DrawerBody>{periodPanel}</DrawerBody>
            <DrawerFooter>
              <Button fullWidth onPress={() => setSheet(null)}>
                {t('done')}
              </Button>
            </DrawerFooter>
          </StandardDrawer>
          <StandardDrawer isOpen={sheet === 'filters'} onOpenChange={(open) => !open && setSheet(null)}>
            <DrawerHeader className="flex-row items-center justify-between gap-2">
              <DrawerHeading>{t('filters')}</DrawerHeading>
              {reset}
            </DrawerHeader>
            <DrawerBody className="flex flex-col gap-4">
              {peopleFilter(false)}
              {resourceFilter(false)}
              {moreFilters}
            </DrawerBody>
            <DrawerFooter>
              <Button fullWidth onPress={() => setSheet(null)} data-cy="statistics-filters-done">
                {t('done')}
              </Button>
            </DrawerFooter>
          </StandardDrawer>
        </>
      ) : (
        <div className="flex min-w-0 items-center gap-2" data-cy="statistics-filter-bar">
          <FilterPopover
            label={periodLabel}
            isSet={isPeriodSet}
            // A custom range shows its days.
            isRigid={period === 'custom'}
            panel={periodPanel}
            data-cy="statistics-period-button"
          >
            <span className="truncate">{periodText}</span>
          </FilterPopover>
          {peopleFilter(true)}
          {resourceFilter(true)}
          <FilterPopover
            label={[moreCount > 0 ? t('moreCount', { count: moreCount }) : t('more'), hideNames ? t('namesHidden') : '']
              .filter(Boolean)
              .join(', ')}
            isSet={moreCount > 0}
            isRigid
            panel={<div className="flex w-64 flex-col gap-4">{moreFilters}</div>}
            data-cy="statistics-more-button"
          >
            <span className="whitespace-nowrap">
              {moreCount > 0 ? t('moreCount', { count: moreCount }) : t('more')}
            </span>
            {hiddenNamesMark}
          </FilterPopover>
          {reset}
          <div className="ml-auto flex min-w-0 shrink-0">{props.savedViews}</div>
        </div>
      )}
    </div>
  );
}
