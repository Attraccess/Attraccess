import { useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { type PaginatedResourceResponseDto, useGetAllResources } from '@attraccess/react-query-client';
import {
  DataTableLoadError,
  SelectableCardList,
  TableDataLoadingIndicator,
  useDataTableQuery,
  useDebouncedQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { SearchField } from '@heroui/react';
import en from './en.json';
import de from './de.json';

/** Results of one search; the search narrows down longer lists. */
const MAX_RESULTS = 30;

export interface PickedResource {
  id: number;
  name: string;
}

interface ResourcePickerProps {
  /** Shown, but not selectable. */
  introducedIds: ReadonlySet<number>;
  selected: PickedResource[];
  onSelectionChange: (selected: PickedResource[]) => void;
}

/** Searches the resources and picks any number of them. Chosen ones stay in sight whatever the search. */
export function ResourcePicker({ introducedIds, selected, onSelectionChange }: Readonly<ResourcePickerProps>) {
  const { t } = useTranslations({ en, de });
  const [search, setSearch] = useState('');
  const searched = useDebouncedQuery(search.trim());
  const query = useGetAllResources<PaginatedResourceResponseDto>(
    { query: { search: searched, page: 1, limit: MAX_RESULTS } },
    undefined,
    {
      placeholderData: keepPreviousData,
    },
  );
  const { error, isLoading } = useDataTableQuery(query, { resetKey: searched });
  const selectedIds = new Set(selected.map(({ id }) => String(id)));
  const found = (query.data?.data ?? []).filter(({ id }) => !selectedIds.has(String(id)));
  const items: PickedResource[] = [...selected, ...found.map(({ id, name }) => ({ id, name }))];

  return (
    <>
      <SearchField value={search} onChange={setSearch} aria-label={t('drawer.searchResources')}>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t('drawer.searchResources')} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {error ? <DataTableLoadError error={error} /> : null}
      {isLoading ? <TableDataLoadingIndicator /> : null}
      {query.data?.data.length === 0 ? <p className="text-sm text-muted">{t('drawer.noResources')}</p> : null}
      <SelectableCardList
        aria-label={t('drawer.resources')}
        selectionMode="multiple"
        selectedIds={selectedIds}
        onSelectionChange={(ids) => onSelectionChange(items.filter(({ id }) => ids.has(String(id))))}
        items={items}
        getItemId={({ id }) => String(id)}
        getItemTextValue={({ name }) => name}
        getItemDataCy={({ id }) => `grant-introductions-resource-${id}`}
        isItemDisabled={({ id }) => introducedIds.has(id)}
        maxHeight={280}
        renderItem={({ id, name }) => (
          <>
            <span className="font-medium wrap-anywhere">{name}</span>
            {introducedIds.has(id) ? <span className="text-sm text-muted">{t('drawer.alreadyIntroduced')}</span> : null}
          </>
        )}
      />
    </>
  );
}
