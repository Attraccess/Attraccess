import { useCallback, useState } from 'react';
import { Autocomplete, Label, ListBox, ListBoxLoadMoreItem, SearchField, Spinner, useFilter } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ProjectOption } from './ProjectOption';
import { ProjectListNotice } from './ProjectListNotice';
import { projectListItems } from './projectListItems';
import { useProjectOptions } from './useProjectOptions';
import { useSelectedProjectName } from './useSelectedProjectName';
import en from './translations/en.json';
import de from './translations/de.json';

const UNASSIGNED_KEY = '__unassigned__';
/** The longest search `GET /projects` accepts. */
const SEARCH_MAX_LENGTH = 100;

/** `project` is the picked project with its name; it is `undefined` for "unassigned". */
type ProjectChangeHandler = (value: number | undefined, project?: ProjectOption) => void;

interface Props {
  value: number | null | undefined;
  onValueChange?: ProjectChangeHandler;
  onChange?: ProjectChangeHandler;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  includeUnassignedOption?: boolean;
  unassignedLabel?: string;
  isDisabled?: boolean;
  includeArchived?: boolean;
  /** Projects that are listed but cannot be picked; `null` stands for the unassigned option. */
  disabledKeys?: ReadonlyArray<number | null>;
  /**
   * The selected project as the caller already knows it (for example the session's project), so its name shows
   * without a request even when it is not among the listed projects. Ignored when its id is not the selected one.
   */
  selectedProject?: ProjectOption | null;
}

/**
 * Picks one of the projects the user may use. The list is searched on the server and loads more projects as it is
 * scrolled, so every project can be reached however many there are.
 */
export function ProjectsSelect(props: Props) {
  const {
    value,
    onValueChange,
    onChange,
    label,
    ariaLabel,
    placeholder,
    includeUnassignedOption,
    unassignedLabel,
    isDisabled,
    includeArchived,
    disabledKeys,
    selectedProject,
  } = props;
  const handleChange: ProjectChangeHandler = onValueChange ?? onChange ?? (() => undefined);
  const { t } = useTranslations({ en, de });
  const { contains } = useFilter({ sensitivity: 'base' });
  // Stable, so the filtered list (and its load-more sentinel) is not rebuilt on every render.
  const filterByName = useCallback((text: string, input: string) => contains(text, input.trim()), [contains]);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  // The last project picked here, whose name stays known after the search that found it is cleared.
  const [picked, setPicked] = useState<ProjectOption>();

  const options = useProjectOptions({ isOpen, search, includeArchived });
  const selectedId = value ?? undefined;
  // The caller's project is current; the loaded pages come next, and the project picked here (which may be stale) last.
  const selectedName = useSelectedProjectName(selectedId, [selectedProject, ...options.projects, picked]);
  // `null` is a chosen "unassigned", `undefined` is nothing chosen yet.
  const isUnassignedSelected = value === null && includeUnassignedOption;
  const selectedKey = isUnassignedSelected ? UNASSIGNED_KEY : (selectedId?.toString() ?? null);
  const unassignedText = unassignedLabel ?? t('unassigned');
  const displayText = (isUnassignedSelected ? unassignedText : selectedName) ?? placeholder;
  const listName = ariaLabel ?? t('field');

  const items = projectListItems({
    isOpen,
    projects: options.projects,
    selected: selectedId !== undefined && selectedName ? { key: String(selectedId), label: selectedName } : undefined,
    // A search looks for projects, from the first typed character on; clearing it brings the unassigned option back.
    unassigned:
      includeUnassignedOption && !options.isSearching ? { key: UNASSIGNED_KEY, label: unassignedText } : undefined,
  });

  const pick = (key: string | number | null) => {
    if (key === null || key === UNASSIGNED_KEY) {
      handleChange(undefined);
      return;
    }
    const id = Number(key);
    const project =
      options.projects.find((candidate) => candidate.id === id) ??
      (id === selectedId && selectedName ? { id, name: selectedName } : undefined);
    if (project) setPicked(project);
    handleChange(id, project);
  };

  return (
    <Autocomplete
      value={selectedKey}
      onChange={pick}
      isOpen={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        if (!open) setSearch('');
      }}
      placeholder={placeholder}
      isDisabled={isDisabled}
      disabledKeys={disabledKeys?.map((key) => (key === null ? UNASSIGNED_KEY : key.toString()))}
      allowsEmptyCollection
      fullWidth
      data-cy="projects-select"
      // A visible label names the field; a second name would be read out in addition.
      aria-label={label ? ariaLabel : listName}
    >
      {label && <Label>{label}</Label>}
      <Autocomplete.Trigger>
        <Autocomplete.Value>{() => displayText}</Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      <Autocomplete.Popover>
        {/* The server searches; filtering the shown rows as well keeps Enter from picking a row the typed text does
            not match while the search request is still on its way. */}
        <Autocomplete.Filter inputValue={search} onInputChange={setSearch} filter={filterByName}>
          <SearchField autoFocus aria-label={t('search')}>
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                placeholder={t('search')}
                maxLength={SEARCH_MAX_LENGTH}
                data-cy="projects-select-search"
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            // With a visible label the list is also named after it ("Suggestions, Project"); repeating the label here
            // would read it out twice.
            aria-label={label ? t('suggestions') : listName}
            // A failed load says so below the list; an empty state here would still add a blank option.
            renderEmptyState={
              options.isError
                ? undefined
                : () => (
                    <ProjectListNotice status={options.isLoading || options.isSearchPending ? 'loading' : 'empty'} />
                  )
            }
          >
            {items.map((item) => (
              <ListBox.Item key={item.key} id={item.key} textValue={item.label} data-cy={`select-item-${item.key}`}>
                {item.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
            {items.length > 0 && (
              <ListBoxLoadMoreItem
                isLoading={options.isLoading || options.isFetchingNextPage}
                onLoadMore={() => {
                  // After a failed page the end of the list stays in view; only "Try again" asks for it again. While a
                  // typed search waits for its request, the shown pages belong to the previous search.
                  const canLoadMore = options.hasNextPage && !options.isFetchingNextPage;
                  if (canLoadMore && !options.isError && !options.isSearchPending) {
                    void options.fetchNextPage();
                  }
                }}
              >
                <div className="flex items-center justify-center gap-2 p-2 text-sm text-muted">
                  <Spinner size="sm" aria-hidden />
                  {t(options.isLoading ? 'loading' : 'loadingMore')}
                </div>
              </ListBoxLoadMoreItem>
            )}
          </ListBox>
          {options.isError && (
            <ProjectListNotice status="error" isRetrying={options.isFetching} onRetry={options.retry} />
          )}
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
