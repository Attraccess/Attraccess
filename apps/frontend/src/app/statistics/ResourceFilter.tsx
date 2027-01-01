import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetAllResourcesInfinite } from '@attraccess/react-query-client';
import { useRef } from 'react';
import { SearchableMultiSelect } from './SearchableMultiSelect';
import { PICKER_STALE_MS, SelectionChange, usePickerSearch } from './usePickerSearch';
import { useSelectionNames } from './useSelectionNames';
import de from './de.json';
import en from './en.json';

const PAGE_SIZE = 50;

interface ResourceFilterProps {
  resourceIds: number[];
  knownResources?: { resourceId: number; resourceName: string }[];
  /** Offers only the resources of this group. */
  groupId: number | undefined;
  onChange: SelectionChange;
  /** A button of the filter bar instead of a labelled field. */
  isCompact?: boolean;
}

/** Picks the resources whose figures are shown, among those the viewer may see; none means all. */
export function ResourceFilter({
  resourceIds,
  knownResources,
  groupId,
  onChange,
  isCompact,
}: Readonly<ResourceFilterProps>) {
  const { t } = useTranslations({ de, en });
  const triggerRef = useRef<HTMLDivElement>(null);
  const { isOpen, query, pickerProps, selectedIds } = usePickerSearch(resourceIds, onChange);
  const names = useSelectionNames({ userIds: [], resourceIds, knownResources, hideNames: false });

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

  return (
    <SearchableMultiSelect
      label={t('resourceFilter.label')}
      emptyText={t('resourceFilter.all')}
      summary={names.resourceSummary(resourceIds)}
      isCompact={isCompact}
      selected={selectedIds.map((id) => ({
        id,
        label: options.find((option) => option.id === id)?.label ?? names.resourceName(id),
      }))}
      options={options}
      {...pickerProps(list)}
      triggerRef={triggerRef}
      footer={
        resourceIds.length > 0
          ? (close) => (
              <Button
                size="sm"
                variant="outline"
                onPress={() => {
                  onChange([]);
                  close();
                }}
                data-cy="statistics-resource-clear"
              >
                {t('resourceFilter.clear')}
              </Button>
            )
          : undefined
      }
      data-cy="statistics-resource-select"
    />
  );
}
