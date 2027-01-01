import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  FindManyResponse,
  GetAllResourcesResponse,
  useFindMany,
  useGetAllResources,
} from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { keepPreviousData } from '@tanstack/react-query';
import { MAX_SELECTION } from './filterParams';
import { PICKER_STALE_MS } from './usePickerSearch';
import de from './de.json';
import en from './en.json';

/**
 * Up to this many entries a summary names them; more are counted. The menu asks for the names of all saved views at
 * once: 50 views with two entries each are just what one request may ask for (`MAX_SELECTION`).
 */
export const NAMED_IN_SUMMARY = 2;

interface SelectionNamesRequest {
  userIds: number[];
  resourceIds: number[];
  /** Names from the figures: a selected resource need not be one the viewer may list. */
  knownResources?: { resourceId: number; resourceName: string }[];
  /** People are only counted, never named. */
  hideNames: boolean;
}

/**
 * The names of chosen people and resources. Used by the filter bar, its pickers and the saved views, which all read
 * them through the same requests.
 */
export function useSelectionNames({ userIds, resourceIds, knownResources, hideNames }: SelectionNamesRequest) {
  const { t } = useTranslations({ de, en });
  // While the names of a changed selection load, those already known stay.
  // The explicit response types are needed, as `keepPreviousData` is generic.
  const people = useFindMany<FindManyResponse>(
    { query: { ids: userIds.slice(0, MAX_SELECTION), limit: MAX_SELECTION } },
    undefined,
    {
      staleTime: PICKER_STALE_MS,
      placeholderData: keepPreviousData,
      enabled: userIds.length > 0 && !hideNames,
    },
  );
  const resources = useGetAllResources<GetAllResourcesResponse>(
    { query: { ids: resourceIds.slice(0, MAX_SELECTION), limit: MAX_SELECTION } },
    undefined,
    { staleTime: PICKER_STALE_MS, placeholderData: keepPreviousData, enabled: resourceIds.length > 0 },
  );

  const toName = (user: Parameters<typeof formatUserDisplayName>[0] & { id: number }) =>
    [user.id, formatUserDisplayName(user)] as const;
  const peopleNames = new Map((people.data?.data ?? []).map(toName));
  const resourceNames = new Map((knownResources ?? []).map((row) => [row.resourceId, row.resourceName]));
  (resources.data?.data ?? []).forEach(({ id, name }) => resourceNames.set(id, name));

  // After a failed request nothing says that the entry does not exist.
  const isLoading = (query: { isLoading: boolean; isPlaceholderData: boolean }) =>
    query.isLoading || query.isPlaceholderData;
  const unnamed = (query: Parameters<typeof isLoading>[0] & { isError: boolean }, id: number, key: string) => {
    if (isLoading(query)) return t('loading');
    return query.isError ? `#${id}` : t(key, { id });
  };
  const personName = (id: number) => peopleNames.get(id) ?? unnamed(people, id, 'people.unknown');
  const resourceName = (id: number) => resourceNames.get(id) ?? unnamed(resources, id, 'resourceFilter.unknown');

  const summarize = (ids: number[], nameOf: (id: number) => string, countKey = 'selectedCount') =>
    ids.length <= NAMED_IN_SUMMARY ? ids.map(nameOf).join(', ') : t(countKey, { count: ids.length });
  const peopleText = (ids: number[], nameOf = personName, countKey?: string) => {
    if (ids.length === 0) return t('people.everyone');
    return hideNames ? t(countKey ?? 'selectedCount', { count: ids.length }) : summarize(ids, nameOf, countKey);
  };
  const resourceText = (ids: number[], nameOf = resourceName, countKey?: string) =>
    ids.length === 0 ? t('resourceFilter.all') : summarize(ids, nameOf, countKey);

  return {
    personName,
    resourceName,
    /** The selected resources as the resource list has them, with their groups. */
    resources: resources.data?.data,
    areResourcesLoading: isLoading(resources),
    /** What a button of the filter says: it names the filter, so a count needs no noun. */
    peopleSummary: (ids: number[], nameOf?: (id: number) => string) => peopleText(ids, nameOf),
    resourceSummary: (ids: number[], nameOf?: (id: number) => string) => resourceText(ids, nameOf),
    /** The same in a line that holds several filters, where a count has to say what it counts. */
    peopleLine: (ids: number[]) => peopleText(ids, personName, 'selectedPeople'),
    resourceLine: (ids: number[]) => resourceText(ids, resourceName, 'selectedResources'),
    /** An entry that was looked up and is not there: it no longer exists, or the viewer may not see it. */
    isUnknownPerson: (id: number) => people.isSuccess && !isLoading(people) && !peopleNames.has(id),
    isUnknownResource: (id: number) => resources.isSuccess && !isLoading(resources) && !resourceNames.has(id),
  };
}
