import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { StatisticsViewFiltersDto, useResourceGroupsGetMany } from '@attraccess/react-query-client';
import { usePeriodText } from './usePeriodText';
import { NAMED_IN_SUMMARY, useSelectionNames } from './useSelectionNames';
import de from './de.json';
import en from './en.json';

/** Longer lists are only counted, so their names are not asked for. */
const namedIds = (lists: number[][]) => [...new Set(lists.filter((ids) => ids.length <= NAMED_IN_SUMMARY).flat())];

/**
 * One line about the filters of a saved view, for the menu and the save dialog. Without the permission to see others,
 * and while names are hidden, people are not named.
 */
export function useViewSummary(
  filtersList: StatisticsViewFiltersDto[],
  options: {
    canSeeOthers: boolean;
    hideNames: boolean;
    knownResources?: { resourceId: number; resourceName: string }[];
  },
) {
  const { canSeeOthers, hideNames, knownResources } = options;
  const { t } = useTranslations({ de, en });
  const periodText = usePeriodText();
  const groups = useResourceGroupsGetMany().data;
  const names = useSelectionNames({
    userIds: canSeeOthers ? namedIds(filtersList.map((filters) => filters.userIds)) : [],
    resourceIds: namedIds(filtersList.map((filters) => filters.resourceIds)),
    hideNames: hideNames || !canSeeOthers,
    knownResources,
  });

  return (filters: StatisticsViewFiltersDto) => {
    const { groupId, maxSessionHours, userIds, resourceIds } = filters;
    let people: string | false = false;
    if (canSeeOthers) people = names.peopleLine(userIds);
    else if (userIds.length > 0) people = t('selectedPeople', { count: userIds.length });
    // Before the groups are read nothing says whether the group exists.
    const unknownGroup = groups ? t('group.unknown', { id: groupId }) : `#${groupId}`;
    const group = groupId && (groups?.find(({ id }) => id === groupId)?.name ?? unknownGroup);
    return [
      periodText(filters.period, filters.start, filters.end),
      people,
      resourceIds.length > 0 && names.resourceLine(resourceIds),
      group,
      maxSessionHours && t('maxHours.short', { hours: maxSessionHours }),
    ]
      .filter(Boolean)
      .join(' · ');
  };
}
