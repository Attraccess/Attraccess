import { useDebouncedQuery, useTranslations } from '@attraccess/plugins-frontend-ui';
import { PaginatedResourceResponseDto, useGetAllResourcesInfinite } from '@attraccess/react-query-client';
import { InfiniteData } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { SearchableMultiSelect } from './SearchableMultiSelect';
import de from './de.json';
import en from './en.json';

const PAGE_SIZE = 50;

interface ResourceFilterProps {
  resourceIds: number[];
  /** The selected resources with their names, as far as the caller knows them. */
  selected: { id: number; name: string }[] | undefined;
  knownResources?: { resourceId: number; resourceName: string }[];
  /** Offers only the resources of this group. */
  groupId: number | undefined;
  onChange: (ids: number[]) => void;
}

/** Picks the resources whose figures are shown, among those the viewer may see; none means all. */
export function ResourceFilter({
  resourceIds,
  selected,
  knownResources,
  groupId,
  onChange,
}: Readonly<ResourceFilterProps>) {
  const { t } = useTranslations({ de, en });
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const triggerRef = useRef<HTMLDivElement>(null);
  const typed = search.trim();
  const debounced = useDebouncedQuery(typed);

  const list = useGetAllResourcesInfinite<InfiniteData<PaginatedResourceResponseDto>>(
    { query: { limit: PAGE_SIZE, search: debounced || undefined, groupId } },
    undefined,
    {
      enabled: isOpen,
      initialPageParam: 1,
      // This list has no `nextPage`.
      getNextPageParam: (lastPage) => {
        const { page, limit, total } = lastPage as unknown as PaginatedResourceResponseDto;
        return page * limit < total ? page + 1 : undefined;
      },
    },
  );

  const options = [
    ...new Map(
      (list.data?.pages ?? []).flatMap((page) => page.data).map(({ id, name }) => [id, { id, label: name }]),
    ).values(),
  ];
  const names = new Map((knownResources ?? []).map(({ resourceId, resourceName }) => [resourceId, resourceName]));
  (selected ?? []).forEach(({ id, name }) => names.set(id, name));
  options.forEach(({ id, label }) => names.set(id, label));

  return (
    <SearchableMultiSelect
      label={t('resourceFilter.label')}
      emptyText={t('resourceFilter.all')}
      clearLabel={t('resourceFilter.clear')}
      selected={resourceIds.map((id) => ({
        id,
        label: names.get(id) ?? t(selected ? 'resourceFilter.unknown' : 'loading', { id }),
      }))}
      options={options}
      onChange={onChange}
      search={search}
      onSearchChange={setSearch}
      isSearchPending={typed !== debounced}
      isOpen={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        if (!open) setSearch('');
      }}
      isLoading={list.isLoading}
      isError={list.isError}
      onRetry={() => void list.refetch()}
      hasNextPage={list.hasNextPage}
      isFetchingNextPage={list.isFetchingNextPage}
      onLoadMore={() => void list.fetchNextPage()}
      triggerRef={triggerRef}
      data-cy="statistics-resource-select"
    />
  );
}
