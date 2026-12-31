import { Autocomplete, Label, ListBox, ListBoxLoadMoreItem, SearchField, Spinner, useFilter } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { XIcon } from 'lucide-react';
import { RefObject, useCallback } from 'react';
import { MAX_SELECTION } from './filterParams';
import de from './de.json';
import en from './en.json';

export interface SelectOption {
  id: number;
  label: string;
}

/** The longest search `GET /users` and `GET /resources` are asked for. */
const SEARCH_MAX_LENGTH = 100;
/** Up to this many selected entries the field names them; more are counted. */
const NAMED_IN_FIELD = 2;

interface SearchableMultiSelectProps {
  label: string;
  /** Shown while nothing is selected, e.g. "Everyone". */
  emptyText: string;
  clearLabel: string;
  selected: SelectOption[];
  /** The loaded search results. */
  options: SelectOption[];
  onChange: (ids: number[]) => void;
  search: string;
  onSearchChange: (search: string) => void;
  /** The results shown still belong to an earlier search. */
  isSearchPending: boolean;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
  /** The field: its button gets the focus back when a button beside the field removes itself. */
  triggerRef: RefObject<HTMLDivElement | null>;
  'data-cy': string;
}

/** A searchable multi select whose results are searched on the server and load more as they are scrolled. */
export function SearchableMultiSelect(props: Readonly<SearchableMultiSelectProps>) {
  const { label, selected, options, search, isSearchPending } = props;
  const { t } = useTranslations({ de, en });
  const { contains } = useFilter({ sensitivity: 'base' });
  // While the server has not answered the typed search, filtering the shown rows keeps Enter from picking one it
  // does not match. Its results are not filtered again: the server also matches what the label does not show.
  const filter = useCallback(
    (text: string, input: string) => !isSearchPending || contains(text, input.trim()),
    [isSearchPending, contains],
  );
  const selectedIds = new Set(selected.map((option) => option.id));
  const isFull = selected.length >= MAX_SELECTION;
  // The selection stays on top, so it can be removed without searching for it.
  const items = [
    ...selected.filter((option) => !search.trim() || contains(option.label, search.trim())),
    ...options.filter((option) => !selectedIds.has(option.id)),
  ];
  const summary =
    selected.length === 0
      ? props.emptyText
      : selected.length <= NAMED_IN_FIELD
        ? selected.map((option) => option.label).join(', ')
        : t('selectedCount', { count: selected.length });

  return (
    <div className="flex w-full items-end gap-1 sm:w-auto">
      <Autocomplete
        selectionMode="multiple"
        value={selected.map((option) => String(option.id))}
        onChange={(keys) => props.onChange([...keys].map(Number))}
        isOpen={props.isOpen}
        onOpenChange={props.onOpenChange}
        allowsEmptyCollection
        disabledKeys={
          isFull
            ? options.filter((option) => !selectedIds.has(option.id)).map((option) => String(option.id))
            : undefined
        }
        fullWidth
        // Labels sit as far from their field as those of the selects beside it.
        className="min-w-0 gap-2 sm:w-56"
        data-cy={props['data-cy']}
      >
        <Label>{label}</Label>
        <Autocomplete.Trigger ref={props.triggerRef}>
          <Autocomplete.Value className="truncate">{() => summary}</Autocomplete.Value>
          <Autocomplete.Indicator />
        </Autocomplete.Trigger>
        <Autocomplete.Popover>
          <Autocomplete.Filter inputValue={search} onInputChange={props.onSearchChange} filter={filter}>
            <SearchField autoFocus aria-label={t('search')}>
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input
                  placeholder={t('search')}
                  maxLength={SEARCH_MAX_LENGTH}
                  data-cy={`${props['data-cy']}-search`}
                />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
            <ListBox
              aria-label={label}
              // A list that could not be loaded says so below, instead of "Nothing found".
              renderEmptyState={
                props.isError
                  ? undefined
                  : () => (
                      <p className="p-3 text-center text-sm text-muted" role="status">
                        {t(props.isLoading || isSearchPending ? 'loading' : 'noMatches')}
                      </p>
                    )
              }
            >
              {items.map((item) => (
                <ListBox.Item key={item.id} id={String(item.id)} textValue={item.label}>
                  {item.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
              {props.hasNextPage && !props.isError && (
                <ListBoxLoadMoreItem
                  isLoading={props.isFetchingNextPage}
                  onLoadMore={() => {
                    if (!props.isFetchingNextPage && !isSearchPending) props.onLoadMore();
                  }}
                >
                  <div className="flex justify-center p-2">
                    <Spinner size="sm" aria-label={t('loading')} />
                  </div>
                </ListBoxLoadMoreItem>
              )}
            </ListBox>
            {isFull && (
              <p className="p-3 text-center text-sm text-muted" role="status">
                {t('selectionFull', { count: MAX_SELECTION })}
              </p>
            )}
            {props.isError && (
              <div className="flex flex-col items-center gap-2 p-3 text-sm text-muted">
                <p role="alert">{t('listError')}</p>
                <Button size="sm" variant="secondary" onPress={props.onRetry}>
                  {t('retry')}
                </Button>
              </div>
            )}
          </Autocomplete.Filter>
        </Autocomplete.Popover>
      </Autocomplete>
      {selected.length > 0 && (
        <Button
          isIconOnly
          variant="ghost"
          aria-label={props.clearLabel}
          onPress={() => {
            props.onChange([]);
            props.triggerRef.current?.querySelector('button')?.focus();
          }}
          data-cy={`${props['data-cy']}-clear`}
        >
          <XIcon size={16} />
        </Button>
      )}
    </div>
  );
}
