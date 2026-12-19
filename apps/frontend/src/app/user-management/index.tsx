import { PageAction, PageHeader, useServerTableQuery, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { PaginatedUsersResponseDto, useFindMany, User } from '@attraccess/react-query-client';
import { UserPlusIcon, Users } from 'lucide-react';
import { InviteUserModal } from './invite-user-modal/index';
import { UserManagementPageFiltersLabel } from './filters/UserManagementPageFiltersLabel';
import { useUserManagementFilters } from './filters/useUserManagementFilters';
import { UserTable } from './components/UserTable';
import { useUserTableColumns } from './components/useUserTableColumns';
import { useLastQueryError } from '../../api/useLastQueryError';
import en from './en.json';
import de from './de.json';

const PAGE_SIZE = 10;

export function UserManagementPage() {
  const { t } = useTranslations({ en, de });
  const filters = useUserManagementFilters();
  const {
    roleIds,
    excludeRoleIds,
    roleMatch,
    emailVerified,
    ssoProviderIds,
    excludeSsoProviderIds,
    ssoProviderNone,
    hasSsoProvider,
    ssoProviderMatch,
    assignRoleId,
    startRoleAssignment,
  } = filters;
  const filterQuery = {
    roleIds,
    excludeRoleIds,
    roleMatch,
    emailVerified: emailVerified === null ? undefined : emailVerified === 'true',
    ssoProviderIds,
    excludeSsoProviderIds,
    ssoProviderNone: ssoProviderNone || undefined,
    hasSsoProvider: hasSsoProvider || undefined,
    ssoProviderMatch,
    includeRoles: true,
  };
  const columns = useUserTableColumns();
  const {
    state: table,
    result: {
      data: searchResult,
      isFetched: isFetchedSearchResult,
      isPending,
      isFetching,
      isPlaceholderData,
      error,
      refetch,
    },
    tableProps,
  } = useServerTableQuery(useFindMany<PaginatedUsersResponseDto>, {
    columns,
    defaultSort: { column: 'name', direction: 'ascending' },
    pageSize: PAGE_SIZE,
    // A blank search is sent as such, as the users API always got it.
    search: { sendEmpty: true },
    query: filterQuery,
    // This view only receives the detailed response because it requires users.read.
    selectRows: (data) => data.data as User[],
  });
  // Kept through a retry, which clears `error` while it runs; a new page, search or filter drops it. Rows of the
  // previous page shown as placeholder during that retry are not this query's data.
  const hasOwnResult = searchResult !== undefined && !isPlaceholderData;
  const loadError = useLastQueryError(
    error,
    hasOwnResult,
    JSON.stringify([table.page, table.sort, table.debouncedQuery.trim(), filterQuery]),
  );

  return (
    <div data-cy="user-management-page">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        backTo="/"
        icon={<Users className="w-6 h-6" />}
        data-cy="user-management-page-header"
        actions={
          [
            {
              key: 'invite-user',
              label: t('actions.inviteUser'),
              icon: <UserPlusIcon className="w-4 h-4" />,
              variant: 'primary',
              renderTrigger: (triggerProps) => (
                <InviteUserModal>{(onOpen) => <Button {...triggerProps} onPress={onOpen} />}</InviteUserModal>
              ),
            },
          ] satisfies PageAction[]
        }
      />

      <div className="mt-6">
        <UserTable
          columns={columns}
          tableProps={{ ...tableProps, isLoading: isPending && !loadError }}
          filterBar={<UserManagementPageFiltersLabel filters={filters} />}
          hasActiveFilters={filters.activeFilters.length > 0}
          assignRoleId={assignRoleId}
          // A loaded page whose background refetch failed keeps its rows or its empty message.
          loadError={loadError && !hasOwnResult ? { onRetry: () => void refetch(), isRetrying: isFetching } : null}
        />

        {roleIds.length === 1 && isFetchedSearchResult && searchResult?.total === 0 ? (
          <div className="flex justify-center mt-3">
            <Button size="sm" variant="primary" onPress={startRoleAssignment}>
              {t('empty.assignRole')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
