import { useQueries, useQuery } from '@tanstack/react-query';
import {
  useResourceGroupsGetMany,
  UseGetAllResourcesKeyFn,
  resourceGroupsResourcesExist,
  getAllResources,
} from '@attraccess/react-query-client';
import { Toolbar } from './toolbar/toolbar';
import { ResourceGroupCard } from './resourceGroupCard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDebounce } from '@attraccess/plugins-frontend-ui';
import { NoResourcesFound } from './noResourcesFound';
import { ActiveUsageSessionsBanner } from './activeUsageSessionsBanner';
import { CreateResourceDrawer } from './createResourceDrawer';
import { useResourcesStatusLive } from '../../utils/live-updates/useResourcesStatusLive';

enum PersistedFilterProps {
  onlyInUseByMe = 'onlyInUseByMe',
  onlyWithPermissions = 'onlyWithPermissions',
  hideEmptyResourceGroups = 'hideEmptyResourceGroups',
}
function getLocalStorageFilterKey(filter: PersistedFilterProps) {
  return `resourceOverview.toolbar.filter.${filter}`;
}

function getValueFromLocalStorage(filter: PersistedFilterProps, defaultValue: boolean) {
  try {
    const value = localStorage.getItem(getLocalStorageFilterKey(filter));
    return value === null ? defaultValue : value === 'true';
  } catch {
    return defaultValue;
  }
}

function persistFilter(filter: PersistedFilterProps, value: boolean) {
  try {
    localStorage.setItem(getLocalStorageFilterKey(filter), value ? 'true' : 'false');
  } catch {
    // Keep filters usable in memory when browser storage is unavailable.
  }
}

export function ResourceOverview() {
  // One subscription for every chip on the page; each event refetches that resource's status.
  useResourcesStatusLive();
  const [createOpen, setCreateOpen] = useState(false);
  const { data: groups } = useResourceGroupsGetMany();

  // The dashboard's resource search opens this page with `?q=`. The term only fills the search field; the field is
  // local state, so `q` leaves the URL, where it would bring back a search the user has since cleared.
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchValue, setSearchValue] = useState(() => searchParams.get('q') ?? '');
  useEffect(() => {
    if (!searchParams.has('q')) return;
    setSearchParams(
      (params) => {
        params.delete('q');
        return params;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);
  const [filterByOnlyInUseByMe, setFilterByOnlyInUseByMeState] = useState(() =>
    getValueFromLocalStorage(PersistedFilterProps.onlyInUseByMe, false),
  );
  const [filterByOnlyWithPermissions, setFilterByOnlyWithPermissionsState] = useState(() =>
    getValueFromLocalStorage(PersistedFilterProps.onlyWithPermissions, true),
  );
  const [filterByHideEmptyResourceGroups, setFilterByHideEmptyResourceGroupsState] = useState(() =>
    getValueFromLocalStorage(PersistedFilterProps.hideEmptyResourceGroups, true),
  );

  const debouncedSearchValue = useDebounce(searchValue, 250);

  const setFilterByOnlyInUseByMe = useCallback((value: boolean) => {
    setFilterByOnlyInUseByMeState(value);
    persistFilter(PersistedFilterProps.onlyInUseByMe, value);
  }, []);

  const setFilterByOnlyWithPermissions = useCallback((value: boolean) => {
    setFilterByOnlyWithPermissionsState(value);
    persistFilter(PersistedFilterProps.onlyWithPermissions, value);
  }, []);

  const setFilterByHideEmptyResourceGroups = useCallback((value: boolean) => {
    setFilterByHideEmptyResourceGroupsState(value);
    persistFilter(PersistedFilterProps.hideEmptyResourceGroups, value);
  }, []);

  const groupIds = useMemo(() => {
    const ids: Array<number | 'none'> = ['none'];

    groups?.forEach((group) => ids.push(group.id));

    return ids;
  }, [groups]);

  // Match the cards' visible group scope; a global resource query can include
  // resources belonging only to hidden groups that this user cannot see.
  const matchingResources = useQueries({
    queries: groupIds.map((groupId) => {
      const params = {
        groupId: groupId === 'none' ? -1 : groupId,
        search: debouncedSearchValue?.trim() || undefined,
        onlyInUseByMe: filterByOnlyInUseByMe,
        onlyWithPermissions: filterByOnlyWithPermissions,
        page: 1,
        // Share the first-page query with ResourceGroupCard instead of fetching twice.
        limit: 10,
      };
      return {
        queryKey: UseGetAllResourcesKeyFn({ query: params }),
        queryFn: () => getAllResources({ query: params, throwOnError: true }).then(({ data }) => data),
        enabled: groups !== undefined,
      };
    }),
  });
  const noMatchingResources = groups !== undefined && matchingResources.every((query) => query.data?.data.length === 0);

  // One server-side visibility check replaces per-group unfiltered probes.
  // Keep it under the resource-list prefix so resource mutations invalidate it.
  const { data: unfilteredResources } = useQuery({
    queryKey: UseGetAllResourcesKeyFn({}, ['visible-existence', groupIds]),
    queryFn: () => resourceGroupsResourcesExist({ throwOnError: true }).then(({ data }) => data),
    enabled: noMatchingResources,
  });
  const hasResources = unfilteredResources?.hasResources ?? false;
  // The server narrowed the list: an empty overview then means "not introduced yet", not "no machines".
  const isRestricted = matchingResources.some((query) => query.data?.visibilityScope === 'permitted');
  const showEmptyState = noMatchingResources && unfilteredResources !== undefined;
  // Only the default filter hides machines that exist. While a cleared search still waits for its debounce, the empty
  // list belongs to the old search.
  const isOnlyPermissionFilterActive =
    filterByOnlyWithPermissions && !filterByOnlyInUseByMe && !searchValue.trim() && !debouncedSearchValue?.trim();

  return (
    <div>
      <Toolbar
        onOpenCreate={() => setCreateOpen(true)}
        search={searchValue}
        onSearchChanged={setSearchValue}
        onlyInUseByMe={filterByOnlyInUseByMe}
        onOnlyInUseByMeChanged={setFilterByOnlyInUseByMe}
        onlyWithPermissions={filterByOnlyWithPermissions}
        onOnlyWithPermissionsChanged={setFilterByOnlyWithPermissions}
        hideEmptyResourceGroups={filterByHideEmptyResourceGroups}
        onHideEmptyResourceGroupsChanged={setFilterByHideEmptyResourceGroups}
        highlightSearch={showEmptyState && hasResources && !isOnlyPermissionFilterActive}
        highlightFilter={showEmptyState && hasResources}
      />

      <ActiveUsageSessionsBanner onShowMySessions={() => setFilterByOnlyInUseByMe(true)} />

      <div className="flex flex-row flex-wrap gap-4">
        {showEmptyState && (
          <NoResourcesFound
            onOpenCreate={() => setCreateOpen(true)}
            hasResources={hasResources}
            isRestricted={isRestricted}
            onShowAllMachines={isOnlyPermissionFilterActive ? () => setFilterByOnlyWithPermissions(false) : undefined}
            onClearFilterAndSearch={() => {
              setFilterByOnlyInUseByMe(false);
              setFilterByOnlyWithPermissions(false);
              setFilterByHideEmptyResourceGroups(false);
              setSearchValue('');
            }}
          />
        )}

        {groupIds.map((id) => (
          <ResourceGroupCard
            key={id}
            groupId={id}
            filter={{
              search: searchValue,
              onlyInUseByMe: filterByOnlyInUseByMe,
              onlyWithPermissions: filterByOnlyWithPermissions,
            }}
            hideIfEmpty={filterByHideEmptyResourceGroups}
            className="flex flex-1 min-w-0 basis-full xl:basis-[calc(50%-1rem)]"
          />
        ))}
      </div>
      <CreateResourceDrawer isOpen={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
