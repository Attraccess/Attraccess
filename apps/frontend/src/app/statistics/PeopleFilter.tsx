import { useTranslations, Button } from '@attraccess/plugins-frontend-ui';
import { useFindMany, useFindManyInfinite } from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { Input, Label, TextField } from '@heroui/react';
import { useRef } from 'react';
import { SearchableMultiSelect } from './SearchableMultiSelect';
import { PICKER_STALE_MS, SelectionChange, usePickerSearch } from './usePickerSearch';
import { MAX_SELECTION } from './filterParams';
import de from './de.json';
import en from './en.json';

const PAGE_SIZE = 50;

interface PeopleFilterProps {
  userIds: number[];
  onChange: SelectionChange;
  ownId: number;
  /** Names are not shown anywhere, only how many people are selected. */
  hideNames: boolean;
}

/** Picks the people whose figures are shown; nobody means everyone. */
export function PeopleFilter({ userIds, onChange, ownId, hideNames }: Readonly<PeopleFilterProps>) {
  const { t } = useTranslations({ de, en });
  const triggerRef = useRef<HTMLDivElement>(null);
  const { isOpen, query, pickerProps } = usePickerSearch(userIds, onChange);

  const list = useFindManyInfinite({ query: { limit: PAGE_SIZE, search: query } }, undefined, {
    enabled: isOpen && !hideNames,
    staleTime: PICKER_STALE_MS,
  });
  const names = useFindMany({ query: { ids: userIds, limit: MAX_SELECTION } }, undefined, {
    enabled: userIds.length > 0 && !hideNames,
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
  const known = new Map(
    [...options, ...(names.data?.data ?? []).map(toOption)].map((option) => [option.id, option.label]),
  );
  const unnamed = (id: number) => {
    if (names.isLoading) return t('loading');
    // After a failed request nothing says that the person does not exist.
    return names.isError ? `#${id}` : t('people.unknown', { id });
  };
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
          selected={userIds.map((id) => ({ id, label: known.get(id) ?? unnamed(id) }))}
          options={options}
          {...pickerProps(list)}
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
