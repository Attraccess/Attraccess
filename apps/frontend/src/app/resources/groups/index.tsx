import { HTMLAttributes, useCallback, useMemo, useState } from 'react';
import { GroupIcon, PlusIcon } from 'lucide-react';
import { FlatSection } from '../../../components/flatSection';
import { ResourceGroupUpsertModal } from '../../resource-groups/upsertModal/resourceGroupUpsertModal';
import { ResourceGroupsTable } from './ResourceGroupsTable';
import {
  UseResourceIntroductionsGetPeopleKeyFn,
  Resource,
  ResourceGroup,
  useGetAllResourcesKey,
  useGetOneResourceById,
  UseGetOneResourceByIdKeyFn,
  useResourceGroupsAddResource,
  useResourceGroupsGetMany,
  useResourceGroupsRemoveResource,
} from '@attraccess/react-query-client';
import { Button, useTranslations, useDataTableQuery } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import en from './en.json';
import de from './de.json';
import { useToastMessage } from '../../../components/toastProvider';
import { sortGroupsByName } from './groupsFilter';

export type ManageResourceGroupsProps = Omit<HTMLAttributes<HTMLElement>, 'children'> & {
  resourceId: number;
  hideHeader?: boolean;
};

export function ManageResourceGroups({ resourceId, hideHeader, ...rest }: Readonly<ManageResourceGroupsProps>) {
  const { t } = useTranslations({ de, en });
  const queryClient = useQueryClient();
  const toast = useToastMessage();

  const resourceQuery = useGetOneResourceById({ path: { id: resourceId } });
  const groupsQuery = useResourceGroupsGetMany();
  const { data: resource } = resourceQuery;
  const { data: groups } = groupsQuery;
  // Without the resource every group would look unassigned, so the table needs both.
  const resourceState = useDataTableQuery(resourceQuery, { resetKey: resourceId });
  const groupsState = useDataTableQuery(groupsQuery);
  const failures = [resourceState.error, groupsState.error].filter((failure) => failure !== null);
  const error =
    failures.length > 0
      ? {
          onRetry: () => failures.forEach((failure) => failure.onRetry?.()),
          isRetrying: failures.some((failure) => failure.isRetrying),
        }
      : null;
  const isLoading = !error && (resourceState.isLoading || groupsState.isLoading);

  const [pendingGroupIds, setPendingGroupIds] = useState<ReadonlySet<number>>(new Set());

  const assignedIds = useMemo<ReadonlySet<number>>(
    () => new Set(resource?.groups?.map((g) => g.id) ?? []),
    [resource?.groups],
  );

  const allGroups = useMemo(() => groups ?? [], [groups]);

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({
      queryKey: UseResourceIntroductionsGetPeopleKeyFn({ path: { resourceId } }),
    });
    queryClient.invalidateQueries({ queryKey: [useGetAllResourcesKey] });
    queryClient.invalidateQueries({
      queryKey: UseGetOneResourceByIdKeyFn({ path: { id: resourceId } }),
    });
  }, [queryClient, resourceId]);

  const markPending = useCallback((groupId: number, on: boolean) => {
    setPendingGroupIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(groupId);
      else next.delete(groupId);
      return next;
    });
  }, []);

  const { mutateAsync: addResourceToGroup } = useResourceGroupsAddResource();
  const { mutateAsync: removeResourceFromGroup } = useResourceGroupsRemoveResource();

  const handleToggle = useCallback(
    async (group: ResourceGroup) => {
      const wasAssigned = assignedIds.has(group.id);
      markPending(group.id, true);

      const resourceKey = UseGetOneResourceByIdKeyFn({ path: { id: resourceId } });
      const previous = queryClient.getQueryData<Resource>(resourceKey);
      if (previous) {
        const nextGroups = wasAssigned
          ? (previous.groups ?? []).filter((g) => g.id !== group.id)
          : [...(previous.groups ?? []), group];
        queryClient.setQueryData<Resource>(resourceKey, { ...previous, groups: nextGroups });
      }

      try {
        if (wasAssigned) {
          await removeResourceFromGroup({ path: { groupId: group.id, resourceId } });
        } else {
          await addResourceToGroup({ path: { groupId: group.id, resourceId } });
        }
        invalidateAll();
      } catch {
        if (previous) queryClient.setQueryData<Resource>(resourceKey, previous);
        toast.error({ title: t('errors.toggleFailed') });
      } finally {
        markPending(group.id, false);
      }
    },
    [
      addResourceToGroup,
      removeResourceFromGroup,
      assignedIds,
      invalidateAll,
      markPending,
      queryClient,
      resourceId,
      toast,
      t,
    ],
  );

  const onGroupCreated = useCallback(
    (group: ResourceGroup) => {
      handleToggle(group);
    },
    [handleToggle],
  );

  const sortedGroups = useMemo(() => sortGroupsByName(allGroups), [allGroups]);

  const resourceName = resource?.name ?? '';

  const content = (
    <ResourceGroupUpsertModal onUpserted={onGroupCreated}>
      {(onOpen: () => void) => (
        <ResourceGroupsTable
          groups={error || isLoading ? [] : sortedGroups}
          isLoading={isLoading}
          error={error}
          assignedIds={assignedIds}
          pendingGroupIds={pendingGroupIds}
          resourceName={resourceName}
          emptyMessage={t('empty.noGroups')}
          onToggle={handleToggle}
          toolbar={
            <Button variant="secondary" size="sm" onPress={onOpen} data-cy="resource-groups-new-group-button">
              <PlusIcon size={16} />
              {t('newGroup')}
            </Button>
          }
        />
      )}
    </ResourceGroupUpsertModal>
  );

  if (hideHeader) {
    return <section {...rest}>{content}</section>;
  }

  return (
    <FlatSection icon={<GroupIcon className="w-4 h-4" />} title={t('title')} {...rest}>
      {content}
    </FlatSection>
  );
}
