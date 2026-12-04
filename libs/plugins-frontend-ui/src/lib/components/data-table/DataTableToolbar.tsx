// The bar above a data table: its search field and the table's own filters
// FEATURE: filterable tables share one search field and filter slot
import type { ReactNode } from 'react';
import { SearchField } from '@heroui/react';
import { useTranslations } from '../../i18n';
import en from './en.json';
import de from './de.json';

interface DataTableToolbarProps {
  /** Shows the search field. */
  hasSearch: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  placeholder?: string;
  /** Other filters of the table, after the search field. */
  children?: ReactNode;
  'data-cy'?: string;
}

/** Full width on small screens; side by side from `sm` up. Renders nothing without search or filters. */
export function DataTableToolbar(props: Readonly<DataTableToolbarProps>) {
  const { hasSearch, query, onQueryChange, placeholder, children } = props;
  const { t } = useTranslations({ en, de });
  if (!hasSearch && !children) return null;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
      {hasSearch && (
        <SearchField
          aria-label={placeholder ?? t('search.label')}
          value={query}
          onChange={onQueryChange}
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
      {children}
    </div>
  );
}
