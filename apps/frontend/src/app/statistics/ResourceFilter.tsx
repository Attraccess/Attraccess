import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetAllResourcesInfinite } from '@attraccess/react-query-client';
import { useRef } from 'react';
import { SearchableMultiSelect } from './SearchableMultiSelect';
import { PICKER_STALE_MS, SelectionChange, usePickerSearch } from './usePickerSearch';
import de from './de.json';
import en from './en.json';

const PAGE_SIZE = 50;

interface ResourceFilterProps {
  resourceIds: number[];
  /** The request for the selected resources, which names them. */
  lookup: { data?: { data: { id: number; name: string }[] }; isLoading: boolean; isError: boolean };
  knownResources?: { resourceId: number; resourceName: string }[];
  /** Offers only the resources of this group. */
  groupId: number | undefined;
  onChange: SelectionChange;
}

/** Picks the resources whose figures are shown, among those the viewer may see; none means all. */
export function ResourceFilter({
  resourceIds,
  lookup,
  knownResources,
  groupId,
  onChange,
}: Readonly<ResourceFilterProps>) {
  const { t } = useTranslations({ de, en });
  const triggerRef = useRef<HTMLDivElement>(null);
  const { isOpen, query, pickerProps } = usePickerSearch(resourceIds, onChange);

  const list = useGetAllResourcesInfinite({ query: { limit: PAGE_SIZE, search: query, groupId } }, undefined, {
    enabled: isOpen,
    staleTime: PICKER_STALE_MS,
    // This list has no `nextPage`.
    getNextPageParam: ({ page, limit, total }) => (page * limit < total ? page + 1 : undefined),
  });

  const options = [
    ...new Map(
      (list.data?.pages ?? []).flatMap((page) => page.data).map(({ id, name }) => [id, { id, label: name }]),
    ).values(),
  ];
  const names = new Map((knownResources ?? []).map(({ resourceId, resourceName }) => [resourceId, resourceName]));
  (lookup.data?.data ?? []).forEach(({ id, name }) => names.set(id, name));
  options.forEach(({ id, label }) => names.set(id, label));
  const unnamed = (id: number) => {
    if (lookup.isLoading) return t('loading');
    // After a failed request nothing says that the resource does not exist.
    return lookup.isError ? `#${id}` : t('resourceFilter.unknown', { id });
  };

  return (
    <SearchableMultiSelect
      label={t('resourceFilter.label')}
      emptyText={t('resourceFilter.all')}
      clearLabel={t('resourceFilter.clear')}
      selected={resourceIds.map((id) => ({ id, label: names.get(id) ?? unnamed(id) }))}
      options={options}
      {...pickerProps(list)}
      triggerRef={triggerRef}
      data-cy="statistics-resource-select"
    />
  );
}
