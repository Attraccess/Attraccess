import { useCallback, useMemo } from 'react';
import {
  DataTable,
  type DataTableFilter,
  useServerTableQuery,
  useTranslations,
  useDataTableQuery,
  StatusAlert,
} from '@attraccess/plugins-frontend-ui';
import { historyTableColumns } from './historyTableColumns';
import {
  useResourceUsageGetHistory,
  ResourceUsage,
  ResourceUsageGetHistoryResponse,
  useGetOneResourceById,
  Resource,
  ResourceType,
  ResourceUsageAction,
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

/** The sessions of the page that belong to the resource's type: usages of a machine, lock actions of a door. */
function sessionsOfType(sessions: readonly ResourceUsage[], resource: Resource | undefined): ResourceUsage[] {
  return sessions.filter((session) => {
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
}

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

  const resourceQuery = useGetOneResourceById({ path: { id: resourceId } });
  const { data: resource } = resourceQuery;
  const resourceState = useDataTableQuery(resourceQuery, {
    errorMessage: { title: t('errorLoadingHistory') },
    resetKey: resourceId,
  });
  // Cells read the running times of the page's sessions, loaded below once the rows are known.
  const columnsFor = (showUser: boolean) =>
    resource
      ? historyTableColumns(t, resource, {
          showUser,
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
  const {
    state: table,
    result: historyResult,
    tableProps,
  } = useServerTableQuery(useResourceUsageGetHistory<ResourceUsageGetHistoryResponse>, {
    // Stable, so the rows (and the operating-duration range read from them) change only with the response.
    // The users filter only adds the user column, which does not sort. The sortable columns depend on the resource's
    // type, so the history loads once the resource did; before, the URL's sort would fall back to the default.
    columns: columnsFor(false),
    prefix: 'history',
    defaultSort: { column: 'startTime', direction: 'descending' },
    filters,
    pageSize: ROWS_PER_PAGE,
    path: { resourceId },
    query: (state) => ({
      userId: canUpdateResources && state.filters[USERS_FILTER] === 'all' ? undefined : user?.id,
    }),
    queryOptions: { enabled: !!user && !!resource },
    errorMessage: { title: t('errorLoadingHistory') },
    selectRows: useCallback((data: ResourceUsageGetHistoryResponse) => sessionsOfType(data.data, resource), [resource]),
  });
  const showAllUsers = canUpdateResources && table.filters[USERS_FILTER] === 'all';
  const filteredHistory = useMemo(() => tableProps.rows ?? [], [tableProps.rows]);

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

  // The columns depend on the resource's type; without it one column holds the loading or error state.
  const columns = resource ? columnsFor(showAllUsers) : [{ id: 'resource', header: null, isRowHeader: true }];

  const historyTable = (
    <DataTable<ResourceUsage>
      aria-label={t('table.ariaLabel')}
      data-cy="resource-usage-history-table"
      {...tableProps}
      columns={columns}
      rowProps={(session) => ({ onAction: () => onSessionClick(session) })}
      filters={filters}
      isLoading={tableProps.isLoading || (!resource && !resourceState.error)}
      error={resourceState.error ?? tableProps.error}
      dependencies={[operatingDurationForPage, updatingSessionIds, resolveProjectId]}
    />
  );

  return (
    <div className="flex flex-col gap-3">
      {/* A failed refresh keeps the rows; without any, the table itself shows the error. */}
      {historyResult.isError && filteredHistory.length > 0 && (
        <StatusAlert status="warning" role="alert" title={t('refreshError')} />
      )}
      {historyTable}
    </div>
  );
};
