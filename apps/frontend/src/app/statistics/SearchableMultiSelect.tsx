import {
  Autocomplete,
  buttonVariants,
  cn,
  Label,
  ListBox,
  ListBoxLoadMoreItem,
  SearchField,
  Spinner,
  useFilter,
} from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ReactNode, RefObject, useCallback } from 'react';
import { MAX_SELECTION } from './filterParams';
import de from './de.json';
import en from './en.json';

export interface SelectOption {
  id: number;
  label: string;
}

/** The longest search `GET /users` and `GET /resources` are asked for. */
const SEARCH_MAX_LENGTH = 100;

interface SearchableMultiSelectProps {
  label: string;
  /** Shown while nothing is selected, e.g. "Everyone". */
  emptyText: string;
  /** Names entries in the field; by default up to two are named and more are counted. */
  summary?: string;
  /** A button of the filter bar: without a visible label, highlighted while something is selected. */
  isCompact?: boolean;
  /** Further actions at the end of the panel. */
  footer?: (close: () => void) => ReactNode;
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
  /** The field: its button gets the focus back when a button of the panel closes it. */
  triggerRef: RefObject<HTMLDivElement | null>;
  'data-cy': string;
}

/**
 * Makes the field of a picker look like the other buttons of the filter bar: the button classes give the shape and
 * colours, and the utilities win over what the field sets for itself when hovered or focused.
 */
const compactTriggerClass = (isSet: boolean) =>
  cn(
    buttonVariants({ variant: isSet ? 'secondary' : 'outline' }),
    'w-full max-w-48 min-w-0 min-h-0 justify-start rounded-3xl border-border ps-3 pe-7 font-medium text-(--button-fg) shadow-none',
    '[&_.autocomplete__indicator]:text-current',
    'bg-(--button-bg) hover:bg-(--button-bg-hover) data-[focus-visible=true]:bg-(--button-bg) data-[hovered=true]:bg-(--button-bg-hover)',
    isSet && 'border-0 font-semibold ring-1 ring-accent',
  );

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
    props.summary ?? (selected.length === 0 ? props.emptyText : selected.map((option) => option.label).join(', '));
  const close = () => {
    props.onOpenChange(false);
    props.triggerRef.current?.querySelector('button')?.focus();
  };

  return (
    <Autocomplete
      selectionMode="multiple"
      value={selected.map((option) => String(option.id))}
      onChange={(keys) => props.onChange([...keys].map(Number))}
      isOpen={props.isOpen}
      onOpenChange={props.onOpenChange}
      allowsEmptyCollection
      disabledKeys={
        isFull ? options.filter((option) => !selectedIds.has(option.id)).map((option) => String(option.id)) : undefined
      }
      fullWidth={!props.isCompact}
      className={props.isCompact ? 'w-auto min-w-0 shrink' : 'min-w-0 gap-2'}
      data-cy={props['data-cy']}
    >
      <Label className={props.isCompact ? 'sr-only' : undefined}>{label}</Label>
      <Autocomplete.Trigger
        ref={props.triggerRef}
        className={props.isCompact ? compactTriggerClass(selected.length > 0) : undefined}
      >
        <Autocomplete.Value
          className={cn('min-w-0 truncate', props.isCompact && 'data-[placeholder=true]:text-current')}
        >
          {() => summary}
        </Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      {/* A button of the filter bar is narrower than what its list shows. */}
      <Autocomplete.Popover className={props.isCompact ? 'w-72 max-w-[calc(100vw-2rem)]' : undefined}>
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
        {props.footer && <div className="flex flex-wrap gap-2 p-2">{props.footer(close)}</div>}
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
