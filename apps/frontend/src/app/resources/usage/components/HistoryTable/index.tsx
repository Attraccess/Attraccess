import { useMemo } from 'react';
import {
  DataTable,
  type DataTableFilter,
  toApiSort,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { historyTableColumns } from './historyTableColumns';
import {
  useResourceUsageGetHistory,
  ResourceUsage,
  useGetOneResourceById,
  ResourceType,
  ResourceUsageAction,
  UsageHistorySortField,
  SortDirection,
  UseResourceUsageGetHistoryKeyFn,
  useResourceUsageGetSessionKey,
} from '@attraccess/react-query-client';
import { useAuth } from '../../../../../hooks/useAuth';
import en from './utils/translations/en.json';
import de from './utils/translations/de.json';
import { attributedOperatingDurationForUsage, useOperatingDuration } from '../../../operatingDuration';
import { ProjectsSelect } from '../../../../../components/projectsSelect/index';
import { useQueryClient } from '@tanstack/react-query';
import { useLiveUpdates } from '../../../../../utils/live-updates';
import { PROJECT_CHANGE_EVENTS, SESSION_EVENTS } from '../../sessionEvents';
import { invalidateSwitchedRecords } from '../../invalidateSwitchedSession';

export interface HistoryTableProps {
  resourceId: number;
  /** Also offers the filter that shows the sessions of every user, not only the own ones. */
  canUpdateResources: boolean;
  onSessionClick: (session: ResourceUsage) => void;
  projectPlaceholder: string;
  resolveProjectId: (session: ResourceUsage) => number | null;
  updatingSessionIds: Record<number, boolean>;
  onProjectChange: (session: ResourceUsage, projectId: number | undefined) => void;
  canViewOperatingDuration: boolean;
}

export interface ProjectAssignmentCellProps {
  session: ResourceUsage;
  canEdit: boolean;
  projectId: number | null;
  isUpdating: boolean;
  placeholder: string;
  unassignedLabel: string;
  onChange: (projectId: number | undefined) => void;
}

export const ProjectAssignmentCell = ({
  session,
  canEdit,
  projectId,
  isUpdating,
  placeholder,
  unassignedLabel,
  onChange,
}: ProjectAssignmentCellProps) => {
  if (!canEdit) {
    return <span>{session.project?.name ?? placeholder}</span>;
  }

  return (
    <div onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
      <ProjectsSelect
        value={projectId ?? undefined}
        onChange={onChange}
        selectedProject={session.project}
        placeholder={placeholder}
        includeUnassignedOption
        unassignedLabel={unassignedLabel}
        isDisabled={isUpdating}
      />
    </div>
  );
};

const ROWS_PER_PAGE = 5;
const USERS_FILTER = 'users';

/** The API's sort fields; the column ids match them. */
const SORTABLE_COLUMNS: readonly `${UsageHistorySortField}`[] = ['startTime', 'endTime', 'usageInMinutes'];

export const HistoryTable = ({
  resourceId,
  canUpdateResources,
  onSessionClick,
  projectPlaceholder,
  resolveProjectId,
  updatingSessionIds,
  onProjectChange,
  canViewOperatingDuration,
}: HistoryTableProps) => {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const filters: DataTableFilter<ResourceUsage>[] = canUpdateResources
    ? [
        {
          id: USERS_FILTER,
          label: t('filters.users.label'),
          defaultValue: 'me',
          options: [
            { value: 'me', label: t('filters.users.me') },
            { value: 'all', label: t('filters.users.all') },
          ],
          expandingValues: ['all'],
          'data-cy': 'resource-usage-history-users-filter',
        },
      ]
    : [];
  const table = useTableUrlState({
    prefix: 'history',
    defaultSort: { column: 'startTime', direction: 'descending' },
    sortableColumns: SORTABLE_COLUMNS,
    filters,
  });
  const showAllUsers = canUpdateResources && table.filters[USERS_FILTER] === 'all';
  const queryClient = useQueryClient();

  // The history tab shows no session panel that would refresh it after a session started, ended, was taken over or
  // changed project elsewhere.
  useLiveUpdates({
    topic: 'resource',
    resourceId,
    onUpdate: (data: { eventType?: string }) => {
      const eventType = data.eventType ?? '';
      if (PROJECT_CHANGE_EVENTS.has(eventType)) {
        void invalidateSwitchedRecords(queryClient, resourceId);
      } else if (SESSION_EVENTS.has(eventType)) {
        // A start, end or takeover changes this machine's rows and an open drawer of one of them. Project pages are
        // not on this tab and refetch when opened.
        void queryClient.invalidateQueries({ queryKey: UseResourceUsageGetHistoryKeyFn({ path: { resourceId } }) });
        void queryClient.invalidateQueries({ queryKey: [useResourceUsageGetSessionKey, { path: { resourceId } }] });
      }
    },
  });

  const {
    data: usageHistory,
    error,
    isLoading,
  } = useResourceUsageGetHistory(
    {
      path: { resourceId },
      query: {
        page: table.page,
        limit: ROWS_PER_PAGE,
        userId: showAllUsers ? undefined : user?.id,
        ...toApiSort<UsageHistorySortField, SortDirection>(table.sort),
      },
    },
    undefined,
    {
      enabled: !!user,
    },
  );

  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });

  const filteredHistory = useMemo(() => {
    return (usageHistory?.data ?? []).filter((session) => {
      if (!resource) {
        return false;
      }

      switch (resource.type) {
        case ResourceType.MACHINE:
          return session.usageAction === ResourceUsageAction.USAGE;
        case ResourceType.DOOR:
          return (
            session.usageAction === ResourceUsageAction.DOOR_LOCK ||
            session.usageAction === ResourceUsageAction.DOOR_UNLOCK ||
            session.usageAction === ResourceUsageAction.DOOR_UNLATCH
          );
        default: {
          const exhaustiveCheck: never = resource?.type;
          throw new Error(`Unknown resource type: ${exhaustiveCheck}`);
        }
      }
    });
  }, [usageHistory?.data, resource]);

  const operatingDurationRange = useMemo(() => {
    if (resource?.type !== ResourceType.MACHINE || filteredHistory.length === 0) {
      return undefined;
    }

    return {
      start: new Date(Math.min(...filteredHistory.map((session) => new Date(session.startTime).getTime()))),
      end: new Date(Math.max(...filteredHistory.map((session) => new Date(session.endTime ?? new Date()).getTime()))),
    };
  }, [filteredHistory, resource?.type]);
  const { data: operatingDurationForPage } = useOperatingDuration(
    resourceId,
    canViewOperatingDuration && operatingDurationRange !== undefined,
    operatingDurationRange,
  );

  if (error) {
    return <div className="text-center py-4 text-red-500">{t('errorLoadingHistory')}</div>;
  }

  const columns = resource
    ? historyTableColumns(t, resource, {
        showUser: showAllUsers,
        renderProjectCell: (session) => (
          <ProjectAssignmentCell
            session={session}
            canEdit={Boolean(session.endTime) && session.userId === user?.id}
            projectId={resolveProjectId(session)}
            isUpdating={Boolean(updatingSessionIds[session.id])}
            placeholder={projectPlaceholder}
            unassignedLabel={projectPlaceholder}
            onChange={(projectId) => onProjectChange(session, projectId)}
          />
        ),
        operatingDuration: {
          canView: canViewOperatingDuration,
          durationMs: (session) => attributedOperatingDurationForUsage(operatingDurationForPage, session.id),
        },
      })
    : [];

  return (
    <DataTable<ResourceUsage>
      aria-label={t('table.ariaLabel')}
      data-cy="resource-usage-history-table"
      columns={columns}
      rows={usageHistory ? filteredHistory : undefined}
      rowProps={(session) => ({
        className: 'cursor-pointer',
        onAction: () => onSessionClick(session),
      })}
      mode="server"
      state={table}
      filters={filters}
      pageSize={ROWS_PER_PAGE}
      totalItems={usageHistory?.total ?? 0}
      isLoading={isLoading || !resource}
      dependencies={[operatingDurationForPage, updatingSessionIds, resolveProjectId]}
    />
  );
};
