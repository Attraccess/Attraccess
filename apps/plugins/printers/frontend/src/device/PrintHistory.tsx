// The history of prints of one printer, sorted, searched and filtered by the server.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Chip } from '@heroui/react';
import {
  DataTable,
  toApiSort,
  useDateTimeFormatter,
  useTableUrlState,
  type DataTableFilter,
  type DataTableColumn,
} from '@attraccess/plugins-frontend-ui';
import { fetchPrints, fetchPrintUsers, type PrinterState, type PrintItem } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { formatElapsed, formatGrams, isRunning, stateColor } from '../shared/format';
import { RefreshNotice } from '../shared/RefreshNotice';

const PAGE_SIZE = 20;
const ALL = 'all';
const SORTABLE = ['startedAt', 'fileName', 'result', 'usedMg', 'printingSeconds', 'person'];
const RESULT_COLOR = { finished: 'success', cancelled: 'warning', failed: 'danger', unknown: 'default' } as const;

/** What a print without a result is doing; a printer that does not answer had begun to print it. */
const stateOf = (print: PrintItem): PrinterState => (print.state && isRunning(print.state) ? print.state : 'printing');

export function PrintHistory({ deviceId }: { deviceId: string }) {
  const { t, language } = usePrinterTranslations();
  const id = Number(deviceId);
  const formatDateTime = useDateTimeFormatter();
  const users = useQuery({ queryKey: ['printers', 'print-users', id], queryFn: () => fetchPrintUsers(id) });
  const filters: DataTableFilter<PrintItem>[] = [
    {
      id: 'result',
      label: t('prints.result'),
      defaultValue: ALL,
      options: [
        { value: ALL, label: t('prints.all') },
        ...(['finished', 'cancelled', 'failed', 'unknown'] as const).map((value) => ({
          value,
          label: t(`result.${value}`),
        })),
      ],
    },
    {
      id: 'person',
      label: t('prints.person'),
      defaultValue: ALL,
      options: [
        { value: ALL, label: t('prints.all') },
        { value: 'none', label: t('prints.noSession') },
        ...(users.data ?? []).map((user) => ({ value: String(user.id), label: user.name })),
      ],
    },
  ];
  const state = useTableUrlState({
    prefix: 'prints',
    defaultSort: { column: 'startedAt', direction: 'descending' },
    sortableColumns: SORTABLE,
    filters,
  });
  const filter = (name: string) => (state.filters[name] === ALL ? undefined : state.filters[name]);
  const query = {
    page: state.page,
    limit: PAGE_SIZE,
    search: state.debouncedQuery.trim(),
    result: filter('result'),
    userId: filter('person'),
    ...toApiSort(state.sort),
  };
  const prints = useQuery({
    queryKey: ['printers', 'prints', id, query],
    queryFn: () => fetchPrints(id, query),
    placeholderData: keepPreviousData,
  });

  const person = (print: PrintItem) => {
    if (print.userName) return print.userName;
    if (print.hasUser) return t('prints.hidden');
    return t('prints.noSession');
  };

  const columns: DataTableColumn<PrintItem>[] = [
    {
      id: 'fileName',
      header: t('prints.file'),
      isRowHeader: true,
      sortable: true,
      cell: (print) => <span className="pr:block pr:min-w-40 pr:break-words">{print.fileName || '–'}</span>,
    },
    { id: 'person', header: t('prints.person'), sortable: true, cell: person },
    {
      id: 'startedAt',
      header: t('prints.started'),
      sortable: true,
      cell: (print) => formatDateTime(print.startedAt),
    },
    {
      id: 'result',
      header: t('prints.result'),
      sortable: true,
      cell: (print) =>
        print.result ? (
          <Chip variant="soft" color={RESULT_COLOR[print.result]}>
            {t(`result.${print.result}`)}
            {print.result !== 'finished' && print.progress !== null && ` (${Math.round(print.progress)} %)`}
          </Chip>
        ) : (
          <Chip variant="soft" color={stateColor(true, stateOf(print))}>
            {t(`state.${stateOf(print)}`)}
          </Chip>
        ),
    },
    {
      id: 'printingSeconds',
      header: t('prints.duration'),
      sortable: true,
      cell: (print) => <span className="pr:whitespace-nowrap">{formatElapsed(print.durationSeconds)}</span>,
    },
    {
      id: 'usedMg',
      header: t('prints.material'),
      sortable: true,
      cell: (print) => (
        <span className="pr:whitespace-nowrap">
          {print.grams === null
            ? t('prints.unknownMaterial')
            : `${print.measured ? '' : `${t('prints.about')} `}${formatGrams(print.grams, language)}`}
        </span>
      ),
    },
  ];

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      {prints.data && <RefreshNotice error={prints.error} />}
      <DataTable
        mode="server"
        aria-label={t('tabs.prints')}
        columns={columns}
        rows={prints.data?.items}
        totalItems={prints.data?.total ?? 0}
        pageSize={PAGE_SIZE}
        state={state}
        filters={filters}
        search
        isLoading={prints.isLoading}
        isPlaceholderData={prints.isPlaceholderData}
        error={
          prints.isError && !prints.data
            ? { title: errorText(prints.error, language), onRetry: () => void prints.refetch() }
            : null
        }
        emptyMessage={t('prints.empty')}
        data-cy="printers-prints"
      />
    </div>
  );
}
