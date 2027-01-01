import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { DateValue, RangeValue } from '@heroui/react';
import { EyeOffIcon } from 'lucide-react';
import { ReactNode, RefObject } from 'react';
import { MoreFilters } from './MoreFilters';
import { NarrowFilterBar } from './NarrowFilterBar';
import { PeopleFilter } from './PeopleFilter';
import { PeriodPanel } from './PeriodPanel';
import { ResetFiltersButton } from './ResetFiltersButton';
import { ResourceFilter } from './ResourceFilter';
import { DEFAULT_PERIOD, StatisticsPeriod } from './statisticsPeriod';
import { usePeriodText } from './usePeriodText';
import { useSelectionNames } from './useSelectionNames';
import { BarLayout } from './useBarLayout';
import { SelectionChange } from './usePickerSearch';
import { WideFilterBar } from './WideFilterBar';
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

/** The filters in one line: a button each on wide screens, sheets on narrow ones. */
export function FilterBar(props: Readonly<FilterBarProps>) {
  const { t } = useTranslations({ de, en });
  const { layout, period, range, people, resourceIds, groups, groupId, maxHours, hideNames } = props;
  const textOfPeriod = usePeriodText();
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
      const resource = names.resources?.find((candidate) => candidate.id === id);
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
      isGroupDisabled={resourceIds.length > 0 && names.areResourcesLoading}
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
  const reset = props.onReset && <ResetFiltersButton isIconOnly={layout === 'tight'} onPress={props.onReset} />;
  const hiddenNamesMark = hideNames && (
    <>
      <EyeOffIcon className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">{t('namesHidden')}</span>
    </>
  );

  const moreCount = (groupId === undefined ? 0 : 1) + (maxHours === undefined ? 0 : 1);
  // On narrow screens everything but the time range is behind one button.
  const setCount = moreCount + ((people?.userIds.length ?? 0) > 0 ? 1 : 0) + (resourceIds.length > 0 ? 1 : 0);
  // Before the groups are read nothing says whether the group exists.
  const unknownGroup = groups ? t('group.unknown', { id: groupId }) : `#${groupId}`;
  const groupName = groups?.find((group) => group.id === groupId)?.name ?? unknownGroup;
  const moreValues = [
    groupId !== undefined && groupName,
    maxHours !== undefined && t('maxHours.short', { hours: maxHours }),
  ].filter(Boolean);
  const summary = [
    people && people.userIds.length > 0 && names.peopleLine(people.userIds),
    resourceIds.length > 0 && names.resourceLine(resourceIds),
    ...moreValues,
  ]
    .filter(Boolean)
    .join(' · ');

  const shared = {
    periodText,
    periodLabel,
    isPeriodSet,
    isCustomPeriod: period === 'custom',
    periodPanel,
    hiddenNamesMark,
    reset,
    savedViews: props.savedViews,
  };

  return (
    <div
      ref={props.barRef}
      role="group"
      aria-label={t('filters')}
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-2 outline-none"
    >
      {layout === 'narrow' ? (
        <NarrowFilterBar
          {...shared}
          setCount={setCount}
          summary={summary}
          filterPanel={
            <>
              {peopleFilter(false)}
              {resourceFilter(false)}
              {moreFilters}
            </>
          }
        />
      ) : (
        <WideFilterBar
          {...shared}
          peopleFilter={peopleFilter(true)}
          resourceFilter={resourceFilter(true)}
          morePanel={moreFilters}
          moreCount={moreCount}
          moreValues={moreValues.join(', ')}
          hideNames={hideNames}
        />
      )}
    </div>
  );
}
