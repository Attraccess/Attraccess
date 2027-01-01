import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFindMany, useGetAllResources } from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { MAX_SELECTION } from './filterParams';
import de from './de.json';
import en from './en.json';

/** Up to this many entries a summary names them; more are counted. */
const NAMED_IN_SUMMARY = 2;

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
  const people = useFindMany({ query: { ids: userIds.slice(0, MAX_SELECTION), limit: MAX_SELECTION } }, undefined, {
    enabled: userIds.length > 0 && !hideNames,
  });
  const resources = useGetAllResources(
    { query: { ids: resourceIds.slice(0, MAX_SELECTION), limit: MAX_SELECTION } },
    undefined,
    { enabled: resourceIds.length > 0 },
  );

  const toName = (user: Parameters<typeof formatUserDisplayName>[0] & { id: number }) =>
    [user.id, formatUserDisplayName(user)] as const;
  const peopleNames = new Map((people.data?.data ?? []).map(toName));
  const resourceNames = new Map((knownResources ?? []).map((row) => [row.resourceId, row.resourceName]));
  (resources.data?.data ?? []).forEach(({ id, name }) => resourceNames.set(id, name));

  // After a failed request nothing says that the entry does not exist.
  const unnamed = (query: { isLoading: boolean; isError: boolean }, id: number, key: string) => {
    if (query.isLoading) return t('loading');
    return query.isError ? `#${id}` : t(key, { id });
  };
  const personName = (id: number) => peopleNames.get(id) ?? unnamed(people, id, 'people.unknown');
  const resourceName = (id: number) => resourceNames.get(id) ?? unnamed(resources, id, 'resourceFilter.unknown');

  const summarize = (ids: number[], nameOf: (id: number) => string) =>
    ids.length <= NAMED_IN_SUMMARY ? ids.map(nameOf).join(', ') : t('selectedCount', { count: ids.length });

  return {
    personName,
    resourceName,
    /** The selected resources as the resource list has them, with their groups. */
    resources,
    peopleSummary: (ids: number[]) => {
      if (ids.length === 0) return t('people.everyone');
      return hideNames ? t('selectedCount', { count: ids.length }) : summarize(ids, personName);
    },
    resourceSummary: (ids: number[]) => (ids.length === 0 ? t('resourceFilter.all') : summarize(ids, resourceName)),
    /** An entry that was looked up and is not there: it no longer exists, or the viewer may not see it. */
    isUnknownPerson: (id: number) => people.isSuccess && !peopleNames.has(id),
    isUnknownResource: (id: number) => resources.isSuccess && !resourceNames.has(id),
  };
}
