import { useDebouncedQuery, useTranslations, Button } from '@attraccess/plugins-frontend-ui';
import { PaginatedUsersResponseDto, useFindMany, useFindManyInfinite } from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { Input, Label, TextField } from '@heroui/react';
import { InfiniteData } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { SearchableMultiSelect } from './SearchableMultiSelect';
import { MAX_SELECTION } from './filterParams';
import de from './de.json';
import en from './en.json';

const PAGE_SIZE = 50;

interface PeopleFilterProps {
  userIds: number[];
  onChange: (ids: number[]) => void;
  ownId: number;
  /** Names are not shown anywhere, only how many people are selected. */
  hideNames: boolean;
}

/** Picks the people whose figures are shown; nobody means everyone. */
export function PeopleFilter({ userIds, onChange, ownId, hideNames }: Readonly<PeopleFilterProps>) {
  const { t } = useTranslations({ de, en });
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const triggerRef = useRef<HTMLDivElement>(null);
  const typed = search.trim();
  const debounced = useDebouncedQuery(typed);

  const list = useFindManyInfinite<InfiniteData<PaginatedUsersResponseDto>>(
    { query: { limit: PAGE_SIZE, search: debounced || undefined } },
    undefined,
    // The generated type requires the paging options although the hook has them.
    {
      enabled: isOpen && !hideNames,
      initialPageParam: 1,
      getNextPageParam: (lastPage) => (lastPage as unknown as { nextPage?: number }).nextPage,
    },
  );
  const names = useFindMany({ query: { ids: userIds, limit: MAX_SELECTION } }, undefined, {
    enabled: userIds.length > 0 && !hideNames,
  });

  const toOption = (user: PaginatedUsersResponseDto['data'][number]) => ({
    id: user.id,
    label: formatUserDisplayName(user),
  });
  const options = [
    ...new Map((list.data?.pages ?? []).flatMap((page) => page.data).map((user) => [user.id, toOption(user)])).values(),
  ];
  const known = new Map(
    [...options, ...((names.data as PaginatedUsersResponseDto | undefined)?.data ?? []).map(toOption)].map((option) => [
      option.id,
      option.label,
    ]),
  );
  const selected = userIds.map((id) => ({
    id,
    label: known.get(id) ?? t(names.isLoading ? 'loading' : 'people.unknown', { id }),
  }));
  const onlyMe = userIds.length === 1 && userIds[0] === ownId;

  return (
    <div className="flex w-full flex-wrap items-end gap-1 sm:w-auto" data-cy="statistics-people">
      {hideNames ? (
        <TextField className="w-full sm:w-56" isReadOnly value={peopleCount()}>
          <Label>{t('people.label')}</Label>
          <Input data-cy="statistics-people-hidden" />
        </TextField>
      ) : (
        <SearchableMultiSelect
          label={t('people.label')}
          emptyText={t('people.everyone')}
          clearLabel={t('people.clear')}
          selected={selected}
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
          data-cy="statistics-people-select"
        />
      )}
      {hideNames && userIds.length > 0 && (
        <Button variant="outline" onPress={() => onChange([])}>
          {t('people.clear')}
        </Button>
      )}
      {!hideNames && !onlyMe && (
        <Button
          variant="outline"
          onPress={() => {
            onChange([ownId]);
            triggerRef.current?.querySelector('button')?.focus();
          }}
          data-cy="statistics-people-me"
        >
          {t('people.onlyMe')}
        </Button>
      )}
    </div>
  );

  function peopleCount() {
    return userIds.length === 0 ? t('people.everyone') : t('selectedCount', { count: userIds.length });
  }
}
