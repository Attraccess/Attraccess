import { useState } from 'react';
import { type UserIntroductionDto, useUserIntroductionsGetMany } from '@attraccess/react-query-client';
import {
  Button,
  DataTable,
  type DataTableColumn,
  type DataTableFilter,
  DateTimeDisplay,
  useDataTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { GraduationCapIcon, PlusIcon } from 'lucide-react';
import { FlatSection } from '../../../../../components/flatSection';
import { IntroductionStatusChip } from '../../../../../components/IntroductionStatusChip';
import { useAuth } from '../../../../../hooks/useAuth';
import { HistoryModalLoader } from '../../../../resources/PeopleManagement/HistoryModalLoader';
import type { PeopleTarget } from '../../../../resources/PeopleManagement/types';
import { GrantIntroductionsDrawer } from './GrantIntroductionsDrawer';
import { introductionTarget } from './introductionTarget';
import { UserIntroductionRowActions } from './UserIntroductionRowActions';
import { useUserIntroductionMutations } from './useUserIntroductionMutations';
import en from './en.json';
import de from './de.json';

const ROWS_PER_PAGE = 10;

interface UserIntroductionsSectionProps {
  userId: number;
  className?: string;
}

/**
 * User management → user: the resources and groups the user is or was introduced to. Hidden without `resources.update`
 * or `resources.access.manage`; only the latter may grant and revoke here.
 */
export function UserIntroductionsSection({ userId, className }: Readonly<UserIntroductionsSectionProps>) {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const canManage = hasPermission('resources.access.manage');
  const canSee = canManage || hasPermission('resources.update');
  const query = useUserIntroductionsGetMany({ path: { userId } }, undefined, { enabled: canSee });
  const tableQuery = useDataTableQuery(query, { errorMessage: { title: t('loadError') }, resetKey: userId });
  const { grant, revoke } = useUserIntroductionMutations(userId);
  const [isGrantOpen, setIsGrantOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<PeopleTarget | null>(null);

  if (!canSee) return null;

  // Granting these again would only restart their retraining period. Where retraining is due, that is the point.
  const current = (query.data ?? []).filter(({ isGranted, isRetrainingDue }) => isGranted && !isRetrainingDue);
  const introducedGroupIds = new Set(current.flatMap(({ resourceGroup }) => resourceGroup?.id ?? []));
  const introducedResourceIds = new Set(current.flatMap(({ resource }) => resource?.id ?? []));

  const columns: DataTableColumn<UserIntroductionDto>[] = [
    {
      id: 'name',
      header: t('columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => introductionTarget(row).name,
      // Searching for a machine also finds the groups that cover it.
      searchValue: (row) => [introductionTarget(row).name, ...(row.resourceGroup?.resources ?? []).map((r) => r.name)],
      cell: (row) => (
        <div className="flex flex-col">
          <span className="font-medium">{introductionTarget(row).name}</span>
          {row.resourceGroup ? (
            <span className="text-sm text-muted">
              {row.resourceGroup.resources.length > 0
                ? t('covers', { resources: row.resourceGroup.resources.map(({ name }) => name).join(', ') })
                : t('coversNothing')}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'type',
      header: t('columns.type'),
      className: 'hidden md:table-cell',
      sortable: true,
      sortValue: (row) => t(`type.${introductionTarget(row).type}`),
      cell: (row) => t(`type.${introductionTarget(row).type}`),
    },
    {
      id: 'status',
      header: t('columns.status'),
      sortable: true,
      sortValue: (row) => Number(row.isGranted) * 2 - Number(row.isRetrainingDue),
      cell: (row) => (
        <div className="flex flex-wrap gap-1">
          <IntroductionStatusChip isValid={row.isGranted} />
          {row.isRetrainingDue ? <Chip color="warning">{t('retrainingDue')}</Chip> : null}
        </div>
      ),
    },
    {
      id: 'changedAt',
      header: t('columns.changedAt'),
      sortable: true,
      sortValue: (row) => new Date(row.changedAt),
      cell: (row) => <DateTimeDisplay date={row.changedAt} />,
    },
    {
      id: 'comment',
      header: t('columns.comment'),
      className: 'hidden md:table-cell',
      cell: (row) => <span className="whitespace-pre-wrap">{row.comment}</span>,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (row) => (
        <UserIntroductionRowActions
          introduction={row}
          canManage={canManage}
          onOpenHistory={setHistoryTarget}
          onGrant={grant}
          onRevoke={revoke}
        />
      ),
    },
  ];

  const filters: DataTableFilter<UserIntroductionDto>[] = [
    {
      id: 'status',
      label: t('filter.label'),
      defaultValue: 'all',
      options: ['all', 'granted', 'retraining', 'revoked'].map((value) => ({ value, label: t(`filter.${value}`) })),
      matches: (row, value) => (value === 'retraining' ? row.isRetrainingDue : row.isGranted === (value === 'granted')),
      'data-cy': 'user-introductions-status-filter',
    },
  ];

  return (
    <FlatSection
      icon={<GraduationCapIcon size={16} />}
      title={t('title')}
      className={className}
      actions={
        canManage ? (
          <Button size="sm" onPress={() => setIsGrantOpen(true)} data-cy="user-introductions-grant">
            <PlusIcon className="size-4" />
            {t('grant')}
          </Button>
        ) : null
      }
      data-cy="user-details-introductions-section"
    >
      <p className="text-sm text-muted mb-2">{t('caption')}</p>
      <DataTable
        {...tableQuery}
        aria-label={t('tableLabel')}
        columns={columns}
        rows={query.data}
        getRowHref={(row) => {
          const { type, id } = introductionTarget(row);
          return type === 'group' ? `/resource-groups/${id}` : `/resources/${id}`;
        }}
        search
        filters={filters}
        defaultSort={{ column: 'name', direction: 'ascending' }}
        pageSize={ROWS_PER_PAGE}
        urlPrefix="introductions"
        emptyMessage={t('empty')}
      />
      {isGrantOpen ? (
        <GrantIntroductionsDrawer
          introducedGroupIds={introducedGroupIds}
          introducedResourceIds={introducedResourceIds}
          onGrant={grant}
          onClose={() => setIsGrantOpen(false)}
        />
      ) : null}
      {historyTarget ? (
        <HistoryModalLoader target={historyTarget} userId={userId} isOpen onClose={() => setHistoryTarget(null)} />
      ) : null}
    </FlatSection>
  );
}
