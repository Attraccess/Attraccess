import { Chip, Spinner } from '@heroui/react';
import { ActivityIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import {
  Button,
  DataTable,
  DataTableColumn,
  DateTimeDisplay,
  toApiSort,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  OperatingTransitionDto,
  OperatingTransitionSortField,
  SortDirection,
  useResourceOperatingDiagnosticsGetTransitions,
} from '@attraccess/react-query-client';
import { FlatSection } from '../../../../components/flatSection';
import en from './en.json';
import de from './de.json';

const PAGE_LIMIT = 10;

/** The API's sort fields; the column ids match them. */
const SORTABLE_COLUMNS: readonly `${OperatingTransitionSortField}`[] = ['timestamp'];

/** The paged history of operating/idle transitions, newest first unless sorted by timestamp. */
export function TransitionsSection({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const table = useTableUrlState({
    prefix: 'transitions',
    defaultSort: { column: 'timestamp', direction: 'descending' },
    sortableColumns: SORTABLE_COLUMNS,
  });
  const { page } = table;
  const { data: transitions, isLoading: isLoadingTransitions } = useResourceOperatingDiagnosticsGetTransitions({
    path: { resourceId },
    query: { page, limit: PAGE_LIMIT, ...toApiSort<OperatingTransitionSortField, SortDirection>(table.sort) },
  });
  // A page holds PAGE_LIMIT intervals, each with up to two transitions, so the footer counts intervals.
  const totalPages = Math.max(1, Math.ceil((transitions?.totalIntervals ?? 0) / PAGE_LIMIT));

  const columns: DataTableColumn<OperatingTransitionDto>[] = [
    {
      id: 'timestamp',
      header: t('transitions.columns.timestamp'),
      isRowHeader: true,
      sortable: true,
      cell: (transition) => <DateTimeDisplay date={new Date(transition.timestamp)} />,
    },
    {
      id: 'state',
      header: t('transitions.columns.state'),
      cell: (transition) => (
        <Chip size="sm" color={transition.state === 'operating' ? 'success' : 'default'}>
          {transition.state === 'operating' ? t('state.operating') : t('state.idle')}
        </Chip>
      ),
    },
    {
      id: 'source',
      header: t('transitions.columns.source'),
      cellClassName: 'text-sm',
      cell: () => t('transitions.sourceFlowSignal'),
    },
    {
      id: 'interval',
      header: t('transitions.columns.interval'),
      cellClassName: 'text-sm text-muted',
      cell: (transition) => `#${transition.intervalId}`,
    },
  ];

  return (
    <FlatSection icon={<ActivityIcon className="w-4 h-4" />} title={t('transitions.title')}>
      {isLoadingTransitions ? (
        <Spinner size="sm" />
      ) : (transitions?.items ?? []).length === 0 && page === 1 ? (
        <p className="text-sm text-muted">{t('transitions.empty')}</p>
      ) : (
        <div className="flex flex-col gap-3" data-testid="diagnostics-transitions">
          <DataTable<OperatingTransitionDto>
            aria-label={t('transitions.title')}
            columns={columns}
            rows={transitions?.items}
            getRowId={(transition) => `${transition.intervalId}-${transition.state}`}
            rowProps={(transition) => ({ textValue: transition.state })}
            mode="server"
            state={table}
            emptyMessage={t('transitions.empty')}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted">
              {t('transitions.page')
                .replace('{page}', `${page}/${totalPages}`)
                .replace('{total}', String(transitions?.totalIntervals ?? 0))}
            </span>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                isDisabled={page <= 1}
                onPress={() => table.setPage(Math.max(1, page - 1))}
                aria-label={t('transitions.previous')}
              >
                <ChevronLeftIcon size={16} />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                isDisabled={page >= totalPages}
                onPress={() => table.setPage(page + 1)}
                aria-label={t('transitions.next')}
              >
                <ChevronRightIcon size={16} />
              </Button>
            </div>
          </div>
        </div>
      )}
    </FlatSection>
  );
}
