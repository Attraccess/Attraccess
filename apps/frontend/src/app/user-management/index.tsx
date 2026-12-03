import {
  PageAction,
  PageHeader,
  toApiSort,
  useDebounce,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { PaginatedUsersResponseDto, useFindMany, UserSortField, SortDirection } from '@attraccess/react-query-client';
import { UserPlusIcon, Users } from 'lucide-react';
import { InviteUserModal } from './invite-user-modal/index';
import { UserManagementPageFiltersLabel } from './filters/UserManagementPageFiltersLabel';
import { useUserManagementFilters } from './filters/useUserManagementFilters';
import { UserTable } from './components/UserTable';
import { USER_TABLE_SORT_COLUMNS } from './components/useUserTableColumns';
import { useLastQueryError } from '../../api/useLastQueryError';
import en from './en.json';
import de from './de.json';

const PAGE_SIZE = 10;

export function UserManagementPage() {
  const { t } = useTranslations({ en, de });
  const filters = useUserManagementFilters();
  const table = useTableUrlState({
    defaultSort: { column: 'name', direction: 'ascending' },
    sortableColumns: USER_TABLE_SORT_COLUMNS,
  });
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
  const debouncedSearch = useDebounce(table.query, 300);
  const usersQuery = {
    limit: PAGE_SIZE,
    page: table.page,
    search: debouncedSearch,
    ...toApiSort<UserSortField, SortDirection>(table.sort),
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

  const {
    data: searchResult,
    isFetched: isFetchedSearchResult,
    isPending,
    isFetching,
    error,
    refetch,
  } = useFindMany<PaginatedUsersResponseDto>({
    query: usersQuery,
  });
  // Kept through a retry, which clears `error` while it runs; a new page, search or filter drops it.
  const loadError = useLastQueryError(error, searchResult !== undefined, JSON.stringify(usersQuery));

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
          searchResult={searchResult}
          state={table}
          pageSize={PAGE_SIZE}
          toolbar={<UserManagementPageFiltersLabel filters={filters} />}
          roleIds={roleIds}
          assignRoleId={assignRoleId}
          isLoading={isPending && !loadError}
          // A loaded page whose background refetch failed keeps its rows or its empty message.
          hasLoadError={!!loadError && !searchResult}
          isRetrying={!!loadError && isFetching}
          onRetry={() => void refetch()}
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
