import { DataTable, type DataTableState, useTranslations } from '@attraccess/plugins-frontend-ui';
import { clearUserFilterParams } from '../filters/filterParams';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { PaginatedUsersResponseDto, User } from '@attraccess/react-query-client';
import { useUserTableColumns } from './useUserTableColumns';
import en from '../en.json';
import de from '../de.json';

interface UserTableProps {
  searchResult: PaginatedUsersResponseDto | undefined;
  /** Sort, search and page, from the URL; the page sends them to the users API. */
  state: DataTableState;
  pageSize: number;
  assignRoleId: number | undefined;
  /** No response for the current page, search and filters has arrived yet. */
  isLoading: boolean;
  /** The current query failed; the body offers a retry instead of claiming there are no users. */
  hasLoadError: boolean;
  isRetrying: boolean;
  onRetry: () => void;
  /** The role, email and SSO filter builder, on its own row below the search field. */
  filterBar: ReactNode;
  /** A filter of the builder is added; an empty result then offers to clear them with the search. */
  hasActiveFilters: boolean;
}

/** The users, sorted, searched and paged by the server. */
export function UserTable(props: Readonly<UserTableProps>) {
  const { searchResult, assignRoleId } = props;
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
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
      filters={[
        {
          kind: 'custom',
          id: 'users',
          content: props.filterBar,
          isActive: props.hasActiveFilters,
          clearUrlParams: (params) => clearUserFilterParams(params),
        },
      ]}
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
      rowProps={(user) => ({
        className: 'cursor-pointer',
        onAction: () => navigate(assignRoleId ? `/users/${user.id}?assignRoleId=${assignRoleId}` : `/users/${user.id}`),
      })}
    />
  );
}
