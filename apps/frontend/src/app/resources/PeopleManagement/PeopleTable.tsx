import type { ReactNode } from 'react';
import { Spinner } from '@heroui/react';
import { DataTable, EmptyState, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { PeopleRowActionsProps } from './PeopleRowActions';
import { PersonRow } from './types';
import { usePeopleColumns } from './usePeopleColumns';
import en from './en.json';
import de from './de.json';

interface PeopleTableProps extends Omit<PeopleRowActionsProps, 'row'> {
  rows: PersonRow[];
  isLoading: boolean;
  /** The table's own filters, next to its search field. */
  toolbar?: ReactNode;
  /** A filter in the toolbar is active. */
  isFiltered?: boolean;
  onClearFilters?: () => void;
}

export function PeopleTable(props: Readonly<PeopleTableProps>) {
  const { rows, isLoading, toolbar, isFiltered, onClearFilters, ...actionProps } = props;
  const { t } = useTranslations({ en, de });
  const columns = usePeopleColumns(actionProps);

  return (
    <DataTable
      aria-label={t('title')}
      columns={columns}
      rows={isLoading ? [] : rows}
      getRowId={(row) => row.user.id}
      search
      toolbar={toolbar}
      isFiltered={isFiltered}
      onClearFilters={onClearFilters}
      urlPrefix="people"
      emptyContent={
        isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner data-cy="people-loading-spinner" />
          </div>
        ) : (
          <EmptyState message={t('emptyState')} />
        )
      }
    />
  );
}
