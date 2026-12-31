import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetAllResources } from '@attraccess/react-query-client';
import { DateValue, RangeValue } from '@heroui/react';
import { Select } from '../../components/select';
import { PeopleFilter } from './PeopleFilter';
import { PeriodPicker } from './PeriodPicker';
import { ResourceFilter } from './ResourceFilter';
import { MAX_SELECTION, MAX_SESSION_HOURS } from './filterParams';
import { StatisticsPeriod } from './statisticsPeriod';
import { SelectionChange } from './usePickerSearch';
import de from './de.json';
import en from './en.json';

const ALL = 'all';

interface StatisticsFiltersProps {
  period: StatisticsPeriod;
  range: RangeValue<DateValue>;
  onPeriodChange: (period: StatisticsPeriod) => void;
  onRangeChange: (range: RangeValue<DateValue>) => void;
  /** Undefined for viewers who only see their own figures. */
  people?: { userIds: number[]; ownId: number; onChange: SelectionChange };
  resourceIds: number[];
  /** Names from the figures: a selected resource need not be one the viewer may list. */
  knownResources?: { resourceId: number; resourceName: string }[];
  onResourcesChange: SelectionChange;
  groups: { id: number; name: string }[] | undefined;
  groupId: number | undefined;
  onGroupChange: (groupId: number | undefined, keptResourceIds: number[]) => void;
  maxHours: string | undefined;
  onMaxHoursChange: (hours: string | undefined) => void;
  hideNames: boolean;
  /** Undefined where there are no names of others to hide. */
  onHideNamesChange?: (hideNames: boolean) => void;
}

export function StatisticsFilters(props: Readonly<StatisticsFiltersProps>) {
  const { t } = useTranslations({ de, en });
  const { resourceIds, groups, groupId, people } = props;
  const selectedQuery = useGetAllResources({ query: { ids: resourceIds, limit: MAX_SELECTION } }, undefined, {
    enabled: resourceIds.length > 0,
  });
  const selected = selectedQuery.data?.data;
  const isKnownGroup = groupId === undefined || !!groups?.some((group) => group.id === groupId);

  const changeGroup = (key: string) => {
    const next = key === ALL ? undefined : Number(key);
    // The groups of a resource that is not loaded, or that the viewer may not list, are unknown. Keeping it can only
    // narrow the figures.
    const isOutside = (id: number) => {
      const resource = selected?.find((candidate) => candidate.id === id);
      return !!resource && !resource.groups?.some((group) => group.id === next);
    };
    const kept = next === undefined ? resourceIds : resourceIds.filter((id) => !isOutside(id));
    props.onGroupChange(next, kept);
  };

  return (
    <PeriodPicker
      period={props.period}
      range={props.range}
      onPeriodChange={props.onPeriodChange}
      onRangeChange={props.onRangeChange}
    >
      {people && <PeopleFilter {...people} hideNames={props.hideNames} />}
      <ResourceFilter
        resourceIds={resourceIds}
        lookup={selectedQuery}
        knownResources={props.knownResources}
        groupId={groupId}
        onChange={props.onResourcesChange}
      />
      <Select
        label={t('group.label')}
        value={groupId === undefined ? ALL : String(groupId)}
        onChange={changeGroup}
        // Which of the selected resources the new group has is only known once they are loaded.
        isDisabled={resourceIds.length > 0 && selectedQuery.isLoading}
        items={[
          { key: ALL, label: t('group.all') },
          ...(groups ?? []).map(({ id, name }) => ({ key: String(id), label: name, textValue: name })),
          ...(isKnownGroup
            ? []
            : // Before the groups are read nothing says whether the group exists.
              [{ key: String(groupId), label: groups ? t('group.unknown', { id: groupId }) : `#${groupId}` }]),
        ]}
        className="w-full sm:w-56"
        data-cy="statistics-group"
      />
      <Select
        label={t('maxHours.label')}
        value={props.maxHours ?? ALL}
        onChange={(key) => props.onMaxHoursChange(key === ALL ? undefined : key)}
        items={[
          { key: ALL, label: t('maxHours.all') },
          ...MAX_SESSION_HOURS.map((hours) => ({ key: hours, label: t('maxHours.upTo', { hours }) })),
        ]}
        className="w-full sm:w-56"
        data-cy="statistics-max-hours"
      />
      {props.onHideNamesChange && (
        // As high as the fields, so the switch sits on their middle line.
        <div className="flex h-9 items-center">
          <LabeledSwitch
            isSelected={props.hideNames}
            onChange={props.onHideNamesChange}
            data-cy="statistics-hide-names"
          >
            {t('hideNames')}
          </LabeledSwitch>
        </div>
      )}
    </PeriodPicker>
  );
}
