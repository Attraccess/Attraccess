import {
  DataTable,
  type ServerDataTableColumn,
  type ServerTableProps,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { clearUserFilterParams } from '../filters/filterParams';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { User } from '@attraccess/react-query-client';
import en from '../en.json';
import de from '../de.json';

interface UserTableProps {
  /** From `useUserTableColumns`; the page sorts its query by them. */
  columns: readonly ServerDataTableColumn<User, string>[];
  /** Sort, search and page from the URL, and the current page of users, from `useServerTableQuery`. */
  tableProps: ServerTableProps<User>;
  assignRoleId: number | undefined;
  /** Shown when the current query failed, instead of claiming there are no users. */
  loadError: { onRetry: () => void; isRetrying: boolean } | null;
  /** The role, email and SSO filter builder, on its own row below the search field. */
  filterBar: ReactNode;
  /** A filter of the builder is added; an empty result then offers to clear them with the search. */
  hasActiveFilters: boolean;
}

/** The users, sorted, searched and paged by the server. */
export function UserTable(props: Readonly<UserTableProps>) {
  const { assignRoleId, loadError } = props;
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();

  return (
    <DataTable<User>
      {...props.tableProps}
      aria-label={t('table.ariaLabel')}
      data-cy="user-management"
      columns={props.columns}
      search={{ placeholder: t('table.inputs.search') }}
      filters={[
        {
          kind: 'custom',
          id: 'users',
          content: props.filterBar,
          isActive: props.hasActiveFilters,
          clearUrlParams: (params) => clearUserFilterParams(params),
        },
      ]}
      loadingLabel={t('table.loading')}
      error={
        loadError
          ? {
              title: t('table.loadError.title'),
              description: t('table.loadError.description'),
              ...loadError,
            }
          : null
      }
      rowProps={(user) => ({
        className: 'cursor-pointer',
        onAction: () => navigate(assignRoleId ? `/users/${user.id}?assignRoleId=${assignRoleId}` : `/users/${user.id}`),
      })}
    />
  );
}
