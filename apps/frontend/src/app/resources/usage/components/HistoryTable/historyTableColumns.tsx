// The columns of a resource's usage history table, by resource type and what the viewer may see
// FEATURE: the usage history sorts by its time and duration columns across all pages
import { type ReactElement } from 'react';
import { Chip } from '@heroui/react';
import { Resource, ResourceUsage } from '@attraccess/react-query-client';
import {
  AttraccessUser,
  DataTableColumn,
  DateTimeDisplay,
  DurationDisplay,
  TFunction,
} from '@attraccess/plugins-frontend-ui';
import { DoorOpenIcon, LockIcon, MessageSquareText, UnlockIcon } from 'lucide-react';
import { ContinuationLabel } from '../ContinuationLabel';

export interface HistoryTableColumnOptions {
  showUser: boolean;
  renderProjectCell?: (session: ResourceUsage) => ReactElement;
  /** Shows the machine running time; `durationMs` reads it for a session (undefined while unknown). */
  operatingDuration?: { canView: boolean; durationMs: (session: ResourceUsage) => number | undefined };
}

function DoorAction({ session, resource, t }: Readonly<{ session: ResourceUsage; resource: Resource; t: TFunction }>) {
  // An access-only door has a single action, Open, stored as a door unlock.
  const actionKey = resource.accessOnly && session.usageAction === 'door.unlock' ? 'door.open' : session.usageAction;
  return (
    <div className="flex items-center gap-2 flex-row flex-grow w-full">
      {session.usageAction === 'door.lock' && <LockIcon />}
      {actionKey === 'door.unlock' && <UnlockIcon />}
      {(actionKey === 'door.unlatch' || actionKey === 'door.open') && <DoorOpenIcon />}
      {t('rows.door.action.' + actionKey)}
    </div>
  );
}

function SessionDuration({ session, t }: Readonly<{ session: ResourceUsage; t: TFunction }>) {
  const hasNotes = ((session.startNotes || '') + (session.endNotes || '')).trim().length > 0;
  return (
    <div className="flex items-center gap-2">
      <DurationDisplay
        minutes={session.usageInMinutes >= 0 ? session.usageInMinutes : null}
        alternativeText={
          <Chip color="accent" variant="soft">
            {t('rows.machine.inProgress')}
          </Chip>
        }
      />
      {hasNotes && <MessageSquareText className="w-4 h-4" role="img" aria-label={t('rows.machine.hasNotes')} />}
    </div>
  );
}

function machineColumns(
  t: TFunction,
  showUser: boolean,
  options: HistoryTableColumnOptions,
): DataTableColumn<ResourceUsage>[] {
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
): DataTableColumn<ResourceUsage>[] {
  const { showUser } = options;
  const userColumn: DataTableColumn<ResourceUsage>[] = showUser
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
