import { useState } from 'react';
import { Autocomplete, Label, ListBox, ListBoxLoadMoreItem, SearchField, Spinner } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ProjectOption } from './ProjectOption';
import { ProjectListNotice } from './ProjectListNotice';
import { useProjectOptions } from './useProjectOptions';
import { useSelectedProjectName } from './useSelectedProjectName';
import en from './translations/en.json';
import de from './translations/de.json';

export type { ProjectOption } from './ProjectOption';

const UNASSIGNED_KEY = '__unassigned__';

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
    includeUnassignedOption,
    unassignedLabel,
    isDisabled,
    includeArchived,
    disabledKeys,
    selectedProject,
  } = props;
  const handleChange: ProjectChangeHandler = onValueChange ?? onChange ?? (() => undefined);
  const { t } = useTranslations({ en, de });
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  // The last project picked here, whose name stays known after the search that found it is cleared.
  const [picked, setPicked] = useState<ProjectOption>();

  const options = useProjectOptions({ isOpen, search, includeArchived });
  const selectedId = value ?? undefined;
  const selectedName = useSelectedProjectName(selectedId, options.projects, [picked, selectedProject]);
  // `null` is a chosen "unassigned", `undefined` is nothing chosen yet.
  const isUnassignedSelected = value === null && includeUnassignedOption;
  const selectedKey = isUnassignedSelected ? UNASSIGNED_KEY : (selectedId?.toString() ?? null);
  const unassignedText = unassignedLabel ?? 'Unassigned';
  const displayText = (isUnassignedSelected ? unassignedText : selectedName) ?? props.placeholder;

  const items: Array<{ key: string; label: string }> = options.projects.map((project) => ({
    key: project.id.toString(),
    label: project.name,
  }));
  // While closed the list is not shown; holding the selected project in it lets the field show it as chosen.
  if (!isOpen && selectedId !== undefined && selectedName && !items.some((item) => item.key === selectedKey)) {
    items.push({ key: selectedKey as string, label: selectedName });
  }
  // A search looks for projects; clearing it brings the unassigned option back.
  if (includeUnassignedOption && !options.isSearching) {
    items.unshift({ key: UNASSIGNED_KEY, label: unassignedText });
  }

  const pick = (key: string | number | null) => {
    if (key === null || key === UNASSIGNED_KEY || key === '') {
      handleChange(undefined);
      return;
    }
    const id = Number(key);
    if (Number.isNaN(id)) {
      handleChange(undefined);
      return;
    }
    const project =
      options.projects.find((candidate) => candidate.id === id) ??
      (id === selectedId && selectedName ? { id, name: selectedName } : undefined);
    if (project) setPicked(project);
    handleChange(id, project);
  };

  return (
    <Autocomplete
      value={selectedKey}
      onChange={(key) => pick(key as string | null)}
      isOpen={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        if (!open) setSearch('');
      }}
      placeholder={props.placeholder}
      isDisabled={isDisabled}
      disabledKeys={disabledKeys?.map((key) => (key === null ? UNASSIGNED_KEY : key.toString()))}
      allowsEmptyCollection
      fullWidth
      data-cy="projects-select"
      // A visible label names the field; a second name would be read out in addition.
      aria-label={props.ariaLabel ?? (label ? undefined : 'Projects Select')}
    >
      {label && <Label>{label}</Label>}
      <Autocomplete.Trigger>
        <Autocomplete.Value>{() => displayText}</Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      <Autocomplete.Popover>
        <Autocomplete.Filter inputValue={search} onInputChange={setSearch}>
          <SearchField autoFocus aria-label={t('search')}>
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t('search')} data-cy="projects-select-search" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            // With a visible label the list is also named after it ("Suggestions, Project"); repeating the label here
            // would read it out twice.
            aria-label={label ? t('suggestions') : (props.ariaLabel ?? 'Projects Select')}
            className="max-h-72 overflow-y-auto"
            renderEmptyState={() => (
              <ProjectListNotice
                isLoading={options.isLoading}
                isError={options.isError}
                onRetry={() => void options.refetch()}
              />
            )}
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
                  // After a failed page the end of the list stays in view; only "Try again" asks for it again.
                  if (options.hasNextPage && !options.isFetchingNextPage && !options.isError) {
                    void options.fetchNextPage();
                  }
                }}
              >
                <div className="flex items-center justify-center gap-2 p-2 text-sm text-muted">
                  <Spinner size="sm" />
                  {t(options.isLoading ? 'loading' : 'loadingMore')}
                </div>
              </ListBoxLoadMoreItem>
            )}
          </ListBox>
          {/* The list's own empty state does not show when it still holds the unassigned option or earlier pages. */}
          {options.isError && items.length > 0 && (
            <ProjectListNotice isLoading={false} isError onRetry={() => void options.refetch()} />
          )}
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
