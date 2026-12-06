// The bar above a data table: its search field, its filters and other controls
// FEATURE: every table filters with the same labelled dropdowns next to its search field
import type { ReactNode } from 'react';
import { SearchField } from '@heroui/react';
import { useTranslations } from '../../i18n';
import { DataTableFilterSelect } from './DataTableFilterSelect';
import type { DataTableCustomFilter, DataTableSelectFilter, DataTableState } from './types';
import en from './en.json';
import de from './de.json';

interface DataTableToolbarProps {
  /** Shows the search field. */
  hasSearch: boolean;
  state: DataTableState;
  placeholder?: string;
  selectFilters: readonly DataTableSelectFilter<never>[];
  customFilters: readonly DataTableCustomFilter[];
  /** Other controls of the table, after the filters. */
  children?: ReactNode;
  'data-cy'?: string;
}

/**
 * Search, then the dropdown filters, then other controls: full width on small screens, side by side from `sm` up.
 * Custom filter editors follow on rows of their own. Renders nothing without any of them.
 */
export function DataTableToolbar(props: Readonly<DataTableToolbarProps>) {
  const { hasSearch, state, placeholder, selectFilters, customFilters, children } = props;
  const { t } = useTranslations({ en, de });
  if (!hasSearch && !children && selectFilters.length === 0 && customFilters.length === 0) return null;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
      {hasSearch && (
        <SearchField
          aria-label={placeholder ?? t('search.label')}
          value={state.query}
          onChange={state.setQuery}
          // Filled with the default colour, so the field stays visible when the table sits on a Card surface.
          variant="secondary"
          className="w-full sm:max-w-xs"
          data-cy={props['data-cy'] ? `${props['data-cy']}-search` : undefined}
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input
              placeholder={placeholder ?? t('search.placeholder')}
              data-cy={props['data-cy'] ? `${props['data-cy']}-search-input` : undefined}
            />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      )}
      {selectFilters.map((filter) => (
        <DataTableFilterSelect
          key={filter.id}
          filter={filter}
          value={state.filters[filter.id] ?? filter.defaultValue}
          onChange={(value) => state.setFilter(filter.id, value)}
        />
      ))}
      {children}
      {customFilters.map((filter) => (
        <div key={filter.id} className="min-w-0 sm:basis-full">
          {filter.content}
        </div>
      ))}
    </div>
  );
}
