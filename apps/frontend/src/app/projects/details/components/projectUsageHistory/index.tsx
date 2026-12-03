import { useState, useCallback } from 'react';
import { Card } from '@heroui/react';
import {
  DataTable,
  DataTableColumn,
  DateTimeDisplay,
  toApiSort,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  useGetProjectUsageHistory,
  ProjectUsageHistorySortField,
  SortDirection,
  ResourceUsage,
} from '@attraccess/react-query-client';
import en from './en.json';
import de from './de.json';
import { UsageNotesModal } from '../../../../resources/usage/components/UsageNotesModal';
import { AttraccessUser } from '@attraccess/plugins-frontend-ui';
import { HistoryHeader } from '../../../../resources/usage/components/HistoryHeader';
import { ContinuationLabel } from '../../../../resources/usage/components/ContinuationLabel';

type ProjectUsageHistoryProps = {
  projectId: number;
};

const ROWS_PER_PAGE = 10;

/** The API's sort fields; the column ids match them. */
const SORTABLE_COLUMNS: readonly `${ProjectUsageHistorySortField}`[] = [
  'resource',
  'startTime',
  'endTime',
  'usageInMinutes',
];

export function ProjectUsageHistory({ projectId }: ProjectUsageHistoryProps) {
  const { t } = useTranslations({ en, de });
  const table = useTableUrlState({
    prefix: 'history',
    defaultSort: { column: 'startTime', direction: 'descending' },
    sortableColumns: SORTABLE_COLUMNS,
  });
  const [selectedSession, setSelectedSession] = useState<ResourceUsage | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const { data, isLoading } = useGetProjectUsageHistory({
    path: { id: projectId },
    query: {
      page: table.page,
      limit: ROWS_PER_PAGE,
      ...toApiSort<ProjectUsageHistorySortField, SortDirection>(table.sort),
    },
  });

  const handleRowAction = useCallback(
    (session: ResourceUsage) => {
      setSelectedSession(session);
      setIsModalOpen(true);
    },
    [setSelectedSession],
  );

  const columns: DataTableColumn<ResourceUsage>[] = [
    {
      id: 'resource',
      header: t('history.columns.resource'),
      isRowHeader: true,
      sortable: true,
      cell: (session) => session.resource?.name ?? '—',
    },
    { id: 'user', header: t('history.columns.user'), cell: (session) => <AttraccessUser user={session.user} /> },
    {
      id: 'startTime',
      header: t('history.columns.start'),
      sortable: true,
      cell: (session) => (
        <>
          <DateTimeDisplay date={session.startTime} />
          <ContinuationLabel previousUsageId={session.previousUsageId} className="w-0 min-w-full" />
        </>
      ),
    },
    {
      id: 'endTime',
      header: t('history.columns.end'),
      sortable: true,
      cell: (session) => (session.endTime ? <DateTimeDisplay date={session.endTime} /> : t('history.inProgress')),
    },
    {
      id: 'usageInMinutes',
      header: t('history.columns.duration'),
      sortable: true,
      cell: (session) =>
        session.usageInMinutes >= 0
          ? t('history.minutes', { count: Math.round(session.usageInMinutes) })
          : t('history.inProgress'),
    },
  ];

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    setSelectedSession(null);
  }, []);

  return (
    <>
      <Card>
        <Card.Header>
          <HistoryHeader
            title={t('history.title')}
            showAllUsers={false}
            setShowAllUsers={() => undefined}
            canUpdateResources={false}
          />
        </Card.Header>
        <Card.Content>
          <DataTable<ResourceUsage>
            aria-label={t('history.title')}
            data-cy="project-usage-history-table"
            columns={columns}
            rows={data?.data}
            rowProps={(session) => ({
              className: 'cursor-pointer',
              onAction: () => handleRowAction(session),
            })}
            mode="server"
            state={table}
            pageSize={ROWS_PER_PAGE}
            totalItems={data?.total ?? 0}
            isLoading={isLoading}
            emptyMessage={t('history.empty')}
          />
        </Card.Content>
      </Card>

      {selectedSession && (
        <UsageNotesModal
          isOpen={isModalOpen}
          onClose={closeModal}
          resourceId={selectedSession.resourceId}
          usageId={selectedSession.id}
        />
      )}
    </>
  );
}
