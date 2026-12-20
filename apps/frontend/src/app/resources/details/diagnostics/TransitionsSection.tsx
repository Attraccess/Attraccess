import { Chip, Spinner } from '@heroui/react';
import { ActivityIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import {
  Button,
  DataTable,
  DateTimeDisplay,
  type ServerDataTableColumn,
  useServerTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  OperatingTransitionDto,
  OperatingTransitionSortField,
  ResourceOperatingDiagnosticsGetTransitionsResponse,
  useResourceOperatingDiagnosticsGetTransitions,
} from '@attraccess/react-query-client';
import { FlatSection } from '../../../../components/flatSection';
import en from './en.json';
import de from './de.json';

const PAGE_LIMIT = 10;

/** The paged history of operating/idle transitions, newest first unless sorted by timestamp. */
export function TransitionsSection({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  // The sortable columns' ids are the transitions API's sort fields.
  const columns: ServerDataTableColumn<OperatingTransitionDto, `${OperatingTransitionSortField}`>[] = [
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

  // The section pages with its own footer (it counts intervals, not rows), so the table shows no pager.
  const {
    state: table,
    result: { data },
    tableProps,
  } = useServerTableQuery(
    useResourceOperatingDiagnosticsGetTransitions<ResourceOperatingDiagnosticsGetTransitionsResponse>,
    {
      columns,
      prefix: 'transitions',
      defaultSort: { column: 'timestamp', direction: 'descending' },
      pageSize: PAGE_LIMIT,
      pagination: false,
      path: { resourceId },
      selectRows: (data) => data.items,
      selectTotal: (data) => data.totalIntervals,
      errorMessage: { title: t('transitions.loadError') },
    },
  );
  const { page } = table;
  // No response while the table shows an error, also while its retry runs.
  const transitions = tableProps.rows === undefined ? undefined : data;
  // A page holds PAGE_LIMIT intervals, each with up to two transitions, so the footer counts intervals.
  const totalPages = Math.max(1, Math.ceil((transitions?.totalIntervals ?? 0) / PAGE_LIMIT));

  return (
    <FlatSection icon={<ActivityIcon className="w-4 h-4" />} title={t('transitions.title')}>
      {tableProps.isLoading ? (
        <Spinner size="sm" />
      ) : !tableProps.error && (transitions?.items ?? []).length === 0 && page === 1 ? (
        <p className="text-sm text-muted">{t('transitions.empty')}</p>
      ) : (
        <div className="flex flex-col gap-3" data-testid="diagnostics-transitions">
          <DataTable<OperatingTransitionDto>
            {...tableProps}
            aria-label={t('transitions.title')}
            columns={columns}
            getRowId={(transition) => `${transition.intervalId}-${transition.state}`}
            rowProps={(transition) => ({ textValue: transition.state })}
            emptyMessage={t('transitions.empty')}
          />
          {/* Without a response there is no count, and the table shows the error and its retry; past page 1 the
              footer stays so the previous pages remain reachable. */}
          {(transitions || page > 1) && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted">
                {transitions
                  ? t('transitions.page')
                      .replace('{page}', `${page}/${totalPages}`)
                      .replace('{total}', String(transitions.totalIntervals))
                  : null}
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
                  isDisabled={!transitions || page >= totalPages}
                  onPress={() => table.setPage(page + 1)}
                  aria-label={t('transitions.next')}
                >
                  <ChevronRightIcon size={16} />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </FlatSection>
  );
}
