import { DataTable, type DataTableFilter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { PeopleRowActionsProps } from './PeopleRowActions';
import { FilterMode, PersonRow } from './types';
import { usePeopleColumns } from './usePeopleColumns';
import en from './en.json';
import de from './de.json';

interface PeopleTableProps extends Omit<PeopleRowActionsProps, 'row'> {
  rows: PersonRow[];
  isLoading: boolean;
}

/** Whether a person has the role the filter asks for. */
function hasRole(row: PersonRow, filter: string): boolean {
  if (filter === 'introducers') return row.isIntroducer;
  if (filter === 'maintainers') return row.isMaintainer;
  if (filter === 'introduced') return row.hasValidIntroduction;
  return true;
}

const ROLE_FILTERS: FilterMode[] = ['all', 'introducers', 'maintainers', 'introduced'];

export function PeopleTable(props: Readonly<PeopleTableProps>) {
  const { rows, isLoading, ...actionProps } = props;
  const { t } = useTranslations({ en, de });
  const columns = usePeopleColumns(actionProps);
  const filters: DataTableFilter<PersonRow>[] = [
    {
      id: 'role',
      label: t('filters.label'),
      defaultValue: 'all',
      options: ROLE_FILTERS.map((value) => ({ value, label: t(`filters.${value}`) })),
      matches: hasRole,
      'data-cy': 'people-filter',
    },
  ];

  return (
    <DataTable
      aria-label={t('title')}
      columns={columns}
      // No stale people while the list loads.
      rows={isLoading ? [] : rows}
      isLoading={isLoading}
      getRowId={(row) => row.user.id}
      search
      filters={filters}
      urlPrefix="people"
      emptyMessage={t('emptyState')}
    />
  );
}
