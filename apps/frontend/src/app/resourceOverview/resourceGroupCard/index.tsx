import {
  useResourceGroupIntroducersIsIntroducer,
  useGetAllResources,
  useResourceGroupsGetOne,
} from '@attraccess/react-query-client';
import { Button, Card, CardProps, Skeleton, Spinner } from '@heroui/react';
import { ResourceListItem } from '../../../components/ResourceListItem';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CogIcon } from 'lucide-react';
import {
  DataTableLoadError,
  EmptyState,
  useDataTableQuery,
  useDebounce,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../hooks/useAuth';
import { FilterProps } from '../filterProps';

import en from './en.json';
import de from './de.json';
import { SimplePagination } from '../../../components/simplePagination';

interface Props {
  groupId: number | 'none';
  filter?: Pick<FilterProps, 'search' | 'onlyInUseByMe' | 'onlyWithPermissions'>;
  hideIfEmpty: boolean;
}

export function ResourceGroupCard(props: Readonly<Props & Omit<CardProps, 'children'>>) {
  const { groupId, filter, hideIfEmpty, ...cardProps } = props;

  const { t } = useTranslations({ de, en });
  const { hasPermission, user } = useAuth();

  const debouncedSearchValue = useDebounce(filter?.search, 250);
  const perPage = 10;
  const search = debouncedSearchValue?.trim() || undefined;
  // Other matches start on their first page: an old page number can lie past their end and hide them all.
  const filterKey = JSON.stringify([search, !!filter?.onlyInUseByMe, !!filter?.onlyWithPermissions]);
  const [paging, setPaging] = useState({ filterKey, page: 1 });
  if (paging.filterKey !== filterKey) setPaging({ filterKey, page: 1 });
  const page = paging.filterKey === filterKey ? paging.page : 1;
  const navigate = useNavigate();

  const groupQuery = useResourceGroupsGetOne({ path: { id: groupId as number } }, undefined, {
    enabled: typeof groupId === 'number',
  });
  const { data: group } = groupQuery;
  const { error: groupError } = useDataTableQuery(groupQuery, {
    errorMessage: { title: t('groupLoadError') },
    resetKey: groupId,
  });

  const resourcesParams = {
    groupId: groupId === 'none' ? -1 : (groupId as number),
    search,
    onlyInUseByMe: filter?.onlyInUseByMe,
    onlyWithPermissions: filter?.onlyWithPermissions,
    page,
    limit: perPage,
  };
  const resourcesQuery = useGetAllResources({ query: resourcesParams });
  const { data: resources, status: fetchStatus, isFetched: isFetchedResources } = resourcesQuery;
  // The error of one search, filter or page must not stand in for another's.
  const { isLoading, error: resourcesError } = useDataTableQuery(resourcesQuery, {
    errorMessage: { title: t('resourcesLoadError') },
    resetKey: resourcesParams,
  });
  // One error block for both requests; its retry repeats the failed ones.
  const failed = resourcesError ?? groupError;
  const loadError = failed && {
    ...failed,
    onRetry: () => {
      resourcesError?.onRetry?.();
      groupError?.onRetry?.();
    },
    isRetrying: !!resourcesError?.isRetrying || !!groupError?.isRetrying,
  };

  const totalPages = useMemo(() => {
    if (!resources?.total) {
      return 1;
    }

    return Math.ceil(resources.total / perPage);
  }, [resources, perPage]);

  const canUpdateResources = hasPermission('resources.update');

  const { data: introductionStatus } = useResourceGroupIntroducersIsIntroducer(
    { path: { groupId: groupId as number, userId: user?.id as number } },
    undefined,
    {
      enabled: !!groupId && !!user?.id && groupId !== 'none',
    },
  );

  const hasAccessToGroupSettings = useMemo(() => {
    return canUpdateResources || introductionStatus?.isIntroducer;
  }, [introductionStatus, canUpdateResources]);

  const title = useMemo(() => {
    if (groupId === 'none') {
      return t('ungrouped');
    }

    const trimmed = group?.name?.trim();
    if (trimmed) return trimmed;
    return groupError ? t('accessibility.unknownGroup') : '';
  }, [groupId, group, groupError, t]);

  const subtitle = useMemo(() => {
    if (groupId === 'none') {
      return t('ungroupedDescription');
    }

    const trimmed = group?.description?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : '';
  }, [groupId, group, t]);

  const accessibleTitle = title?.trim() ? title : t('accessibility.unknownGroup');

  const groupIsFetched = groupId === 'none' || group !== undefined;

  if (hideIfEmpty && fetchStatus === 'success' && groupIsFetched && resources?.data.length === 0) {
    return null;
  }

  return (
    <Card aria-label={accessibleTitle} {...cardProps}>
      <Card.Header className="flex flex-row items-start justify-between border-b border-separator pb-4">
        {groupIsFetched || groupError ? (
          <div className="min-w-0">
            <Card.Title className="text-lg font-semibold tracking-tight">{title}</Card.Title>
            {subtitle && <Card.Description className="mt-1 text-muted">{subtitle}</Card.Description>}
          </div>
        ) : (
          <Skeleton className="w-full h-10" />
        )}

        {groupId !== 'none' && hasAccessToGroupSettings && (
          <Button
            variant="ghost"
            onPress={() => navigate(`/resource-groups/${groupId}`)}
            isIconOnly
            aria-label={t('actions.openGroupSettings')}
          >
            <CogIcon />
          </Button>
        )}
      </Card.Header>

      <Card.Content>
        {loadError && <DataTableLoadError error={loadError} data-cy="resource-group-card" />}
        {!resourcesError &&
          (isLoading ? (
            <div className="flex justify-center py-6">
              <Spinner aria-label={t('loading')} />
            </div>
          ) : resources?.data.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="divide-y divide-separator">
              {(resources?.data ?? []).map((resource) => (
                <ResourceListItem
                  key={resource.id}
                  resource={resource}
                  onPress={() => navigate(`/resources/${resource.id}`)}
                />
              ))}
            </div>
          ))}
      </Card.Content>

      <Card.Footer className="flex w-full justify-center">
        {isFetchedResources && !resourcesError && (
          <SimplePagination
            showControls
            page={page}
            total={totalPages}
            onChange={(page) => setPaging({ filterKey, page })}
          />
        )}
      </Card.Footer>
    </Card>
  );
}
