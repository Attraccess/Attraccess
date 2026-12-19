// The columns of a resource's usage history table, by resource type and what the viewer may see
// FEATURE: the usage history sorts by its time and duration columns across all pages
import { type ReactElement } from 'react';
import { Resource, ResourceUsage, UsageHistorySortField } from '@attraccess/react-query-client';
import {
  AttraccessUser,
  type ServerDataTableColumn,
  DateTimeDisplay,
  DurationDisplay,
  TFunction,
} from '@attraccess/plugins-frontend-ui';
import { ContinuationLabel } from '../ContinuationLabel';
import { DoorAction } from './DoorAction';
import { SessionDuration } from './SessionDuration';

export interface HistoryTableColumnOptions {
  showUser: boolean;
  renderProjectCell?: (session: ResourceUsage) => ReactElement;
  /** Shows the machine running time; `durationMs` reads it for a session (undefined while unknown). */
  operatingDuration?: { canView: boolean; durationMs: (session: ResourceUsage) => number | undefined };
}

/** A column of the history; the sortable ones' ids are the history API's sort fields. */
type HistoryColumn = ServerDataTableColumn<ResourceUsage, `${UsageHistorySortField}`>;

function machineColumns(t: TFunction, showUser: boolean, options: HistoryTableColumnOptions): HistoryColumn[] {
  const { operatingDuration, renderProjectCell } = options;
  return [
    {
      id: 'startTime',
      header: t('headers.machine.startTime'),
      isRowHeader: !showUser,
      sortable: true,
      cellClassName: 'whitespace-nowrap',
      cell: (session) => (
        <>
          <DateTimeDisplay date={session.startTime} />
          {/* Wraps below the date and adds nothing to the column's width, which would squeeze the others. */}
          <ContinuationLabel previousUsageId={session.previousUsageId} className="w-0 min-w-full whitespace-normal" />
        </>
      ),
    },
    {
      id: 'endTime',
      header: t('headers.machine.endTime'),
      sortable: true,
      className: 'hidden lg:table-cell',
      cellClassName: 'whitespace-nowrap',
      cell: (session) => <DateTimeDisplay date={session.endTime} />,
    },
    {
      id: 'usageInMinutes',
      header: t('headers.machine.duration'),
      sortable: true,
      cellClassName: 'whitespace-nowrap',
      cell: (session) => <SessionDuration session={session} t={t} />,
    },
    ...(operatingDuration?.canView
      ? [
          {
            id: 'operatingDuration',
            header: t('headers.machine.operatingDuration'),
            className: 'hidden xl:table-cell',
            cellClassName: 'whitespace-nowrap',
            cell: (session: ResourceUsage) => {
              const durationMs = operatingDuration.durationMs(session);
              return durationMs === undefined ? '—' : <DurationDisplay minutes={durationMs / 60_000} />;
            },
          },
        ]
      : []),
    {
      id: 'project',
      header: t('headers.machine.project'),
      className: 'hidden 2xl:table-cell',
      cell: (session) => (renderProjectCell ? renderProjectCell(session) : session.project?.name),
    },
    {
      id: 'supervisor',
      header: t('headers.machine.supervisor'),
      className: 'hidden md:table-cell',
      cell: (session) =>
        session.supervisorUser ? (
          <AttraccessUser user={session.supervisorUser} variant="mini" />
        ) : (
          <span className="text-gray-400 dark:text-gray-500">—</span>
        ),
    },
  ];
}

/** The user column only shows with `showUser`; time columns sort on the server by the usage history's sort fields. */
export function historyTableColumns(
  t: TFunction,
  resource: Resource,
  options: HistoryTableColumnOptions,
): HistoryColumn[] {
  const { showUser } = options;
  const userColumn: HistoryColumn[] = showUser
    ? [
        {
          id: 'user',
          header: t('headers.user'),
          isRowHeader: true,
          cell: (session) => <AttraccessUser user={session.user} />,
        },
      ]
    : [];

  if (resource.type === 'machine') return [...userColumn, ...machineColumns(t, showUser, options)];
  return [
    ...userColumn,
    {
      id: 'startTime',
      header: t('headers.door.time'),
      isRowHeader: !showUser,
      sortable: true,
      cell: (session) => <DateTimeDisplay date={session.startTime} />,
    },
    {
      id: 'action',
      header: t('headers.door.action'),
      className: 'hidden md:table-cell',
      cell: (session) => <DoorAction session={session} resource={resource} t={t} />,
    },
  ];
}
