import { useTranslations, Button } from '@attraccess/plugins-frontend-ui';
import { useFindManyInfinite } from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { Input, Label, TextField } from '@heroui/react';
import { useRef } from 'react';
import { FilterPopover } from './FilterPopover';
import { SearchableMultiSelect } from './SearchableMultiSelect';
import { PICKER_STALE_MS, SelectionChange, usePickerSearch } from './usePickerSearch';
import { useSelectionNames } from './useSelectionNames';
import de from './de.json';
import en from './en.json';

const PAGE_SIZE = 50;

interface PeopleFilterProps {
  userIds: number[];
  onChange: SelectionChange;
  ownId: number;
  /** Names are not shown anywhere, only how many people are selected. */
  hideNames: boolean;
  /** A button of the filter bar instead of a labelled field. */
  isCompact?: boolean;
}

/** Picks the people whose figures are shown; nobody means everyone. */
export function PeopleFilter({ userIds, onChange, ownId, hideNames, isCompact }: Readonly<PeopleFilterProps>) {
  const { t } = useTranslations({ de, en });
  const triggerRef = useRef<HTMLDivElement>(null);
  const { isOpen, query, pickerProps, selectedIds } = usePickerSearch(userIds, onChange);
  const names = useSelectionNames({ userIds, resourceIds: [], hideNames });

  const list = useFindManyInfinite({ query: { limit: PAGE_SIZE, search: query } }, undefined, {
    enabled: isOpen && !hideNames,
    staleTime: PICKER_STALE_MS,
  });
  const toOption = (user: Parameters<typeof formatUserDisplayName>[0] & { id: number }) => ({
    id: user.id,
    label: formatUserDisplayName(user),
  });
  const options = [
    ...new Map(
      (list.data?.pages ?? []).flatMap((page) => page.data.map(toOption)).map((option) => [option.id, option]),
    ).values(),
  ];
  const onlyMe = userIds.length === 1 && userIds[0] === ownId;

  if (hideNames) {
    const count = names.peopleSummary(userIds);
    const hidden = (
      <>
        <TextField className="w-full min-w-0" isReadOnly value={count}>
          <Label>{t('people.label')}</Label>
          <Input data-cy="statistics-people-hidden" />
        </TextField>
        {userIds.length > 0 && (
          <Button variant="outline" onPress={() => onChange([])} data-cy="statistics-people-clear">
            {t('people.clear')}
          </Button>
        )}
      </>
    );
    // The bar has room for a button only; the field is in what it opens.
    if (isCompact) {
      return (
        <div className="flex min-w-0" data-cy="statistics-people">
          <FilterPopover
            label={`${t('people.label')}: ${count}`}
            isSet={userIds.length > 0}
            panel={<div className="flex w-56 flex-col gap-3">{hidden}</div>}
            data-cy="statistics-people-button"
          >
            <span className="truncate">{count}</span>
          </FilterPopover>
        </div>
      );
    }
    return (
      <div className="flex min-w-0 items-end gap-2" data-cy="statistics-people">
        {hidden}
      </div>
    );
  }

  return (
    <div className={isCompact ? 'flex min-w-0' : 'w-full'} data-cy="statistics-people">
      <SearchableMultiSelect
        label={t('people.label')}
        emptyText={t('people.everyone')}
        summary={names.peopleSummary(userIds)}
        isCompact={isCompact}
        selected={selectedIds.map((id) => ({
          id,
          label: options.find((option) => option.id === id)?.label ?? names.personName(id),
        }))}
        options={options}
        {...pickerProps(list)}
        triggerRef={triggerRef}
        footer={(close) => (
          <>
            {!onlyMe && (
              <Button
                size="sm"
                variant="outline"
                onPress={() => {
                  onChange([ownId]);
                  close();
                }}
                data-cy="statistics-people-me"
              >
                {t('people.onlyMe')}
              </Button>
            )}
            {userIds.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                onPress={() => {
                  onChange([]);
                  close();
                }}
                data-cy="statistics-people-clear"
              >
                {t('people.clear')}
              </Button>
            )}
          </>
        )}
        data-cy="statistics-people-select"
      />
    </div>
  );
}
