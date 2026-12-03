import { DataTable, type DataTableState, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { PaginatedUsersResponseDto, useListRoles, User } from '@attraccess/react-query-client';
import { useUserTableColumns } from './useUserTableColumns';
import en from '../en.json';
import de from '../de.json';

interface UserTableProps {
  searchResult: PaginatedUsersResponseDto | undefined;
  /** Sort, search and page, from the URL; the page sends them to the users API. */
  state: DataTableState;
  pageSize: number;
  roleIds: number[];
  assignRoleId: number | undefined;
  /** No response for the current page, search and filters has arrived yet. */
  isLoading: boolean;
  /** The current query failed; the body offers a retry instead of claiming there are no users. */
  hasLoadError: boolean;
  isRetrying: boolean;
  onRetry: () => void;
  /** The role, email and SSO filters, next to the search field. */
  toolbar?: ReactNode;
}

/** The users, sorted, searched and paged by the server. */
export function UserTable(props: Readonly<UserTableProps>) {
  const { searchResult, roleIds, assignRoleId } = props;
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { data: roles } = useListRoles();
  const columns = useUserTableColumns();

  return (
    <DataTable<User>
      aria-label={t('table.ariaLabel')}
      data-cy="user-management"
      columns={columns}
      // This view only receives the detailed response because it requires users.read.
      rows={(searchResult?.data ?? []) as User[]}
      mode="server"
      state={props.state}
      totalItems={searchResult?.total ?? 0}
      pageSize={props.pageSize}
      search={{ placeholder: t('table.inputs.search') }}
      toolbar={props.toolbar}
      isLoading={props.isLoading}
      loadingLabel={t('table.loading')}
      error={
        props.hasLoadError
          ? {
              title: t('table.loadError.title'),
              description: t('table.loadError.description'),
              onRetry: props.onRetry,
              isRetrying: props.isRetrying,
            }
          : null
      }
      emptyMessage={
        roleIds.length
          ? t('empty.role', { role: roles?.find((role) => role.id === roleIds[0])?.name ?? roleIds[0] })
          : undefined
      }
      rowProps={(user) => ({
        className: 'cursor-pointer',
        onAction: () => navigate(assignRoleId ? `/users/${user.id}?assignRoleId=${assignRoleId}` : `/users/${user.id}`),
      })}
    />
  );
}
