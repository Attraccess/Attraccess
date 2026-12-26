// The files of the slicer page: each with where it stands on the printers, and uploading a new one.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DataTable,
  PageHeader,
  StatusAlert,
  StatusDialog,
  TableActionsColumnHeader,
  TableRowActions,
  filterRows,
  sortRows,
  useDateTimeFormatter,
  useTableUrlState,
  type DataTableColumn,
  type DataTableFilter,
  type DataTableSort,
  type TableRowAction,
} from '@attraccess/plugins-frontend-ui';
import { PrinterIcon, Trash2Icon } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { LibraryEntry, SlicedFileView } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { LibraryCards } from './LibraryCards';
import { libraryKey } from './projectCache';
import { SlicedPrintersDialog } from './SlicedPrintersDialog';
import { StandingChips } from './StandingChips';
import { deleteModel, deleteSliced, fetchLibrary, fetchOverview, fetchSliced, slicerPath } from './slicerApi';
import { UploadModelButton } from './UploadModelButton';

/** How soon to look again while something is being sliced. */
const BUSY_MS = 3000;

const ALL = 'all';
const MINE = 'mine';
const PAGE_SIZE = 10;
const NEWEST: DataTableSort = { column: 'used', direction: 'descending' };

/** Sliced files and models count separately, so their ids can be the same. */
const rowId = (entry: LibraryEntry) => `${entry.kind}-${entry.id}`;

export function LibraryList({ printerId, from }: { printerId: number | null; from: number | null }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const formatDate = useDateTimeFormatter({ showTime: false });
  const overview = useQuery({ queryKey: ['printers', 'overview'], queryFn: fetchOverview });
  const manager = !!overview.data?.manager;
  const userId = overview.data?.userId;
  const entries = useQuery({
    queryKey: [...libraryKey, manager],
    queryFn: () => fetchLibrary(manager),
    enabled: overview.isSuccess,
    refetchInterval: ({ state: { data } }) =>
      data?.some((entry) => entry.printers.some((item) => item.state === 'waiting' || item.state === 'running'))
        ? BUSY_MS
        : false,
  });
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<SlicedFileView | null>(null);
  const printers = overview.data?.printers ?? [];
  const reload = () => client.invalidateQueries({ queryKey: libraryKey });

  const change = (entry: LibraryEntry) =>
    void fetchSliced(entry.id).then(setAsked, (failure) => setError(errorText(failure, language)));

  const owners = [...new Map((entries.data ?? []).map((entry) => [entry.userId, entry.owner])).entries()].filter(
    ([id, name]) => id !== userId && name,
  );
  const filters: DataTableFilter<LibraryEntry>[] = [
    {
      id: 'printer',
      label: t('slicer.files.printer'),
      defaultValue: ALL,
      options: [
        { value: ALL, label: t('prints.all') },
        ...printers.map((printer) => ({ value: String(printer.id), label: printer.name })),
      ],
      matches: (entry, value) => entry.printers.some((item) => String(item.printerId) === value),
    },
    // Who manages the printers can look at everybody's files, starting with their own.
    ...(manager
      ? [
          {
            id: 'owner',
            label: t('slicer.files.owner'),
            defaultValue: MINE,
            options: [
              { value: MINE, label: t('slicer.files.mine') },
              { value: ALL, label: t('slicer.files.everybody') },
              ...owners.map(([id, name]) => ({ value: String(id), label: name as string })),
            ],
            expandingValues: [ALL, ...owners.map(([id]) => String(id))],
            matches: (entry: LibraryEntry, value: string) =>
              value === ALL || entry.userId === (value === MINE ? userId : Number(value)),
          },
        ]
      : []),
  ];

  const actionsOf = (entry: LibraryEntry): TableRowAction[] => [
    ...(entry.kind === 'sliced'
      ? [{ key: 'printers', label: t('slicer.files.change'), icon: PrinterIcon, onPress: () => change(entry) }]
      : []),
    {
      key: 'delete',
      label: t('files.delete'),
      icon: Trash2Icon,
      tone: 'danger' as const,
      confirm: {
        title: t('files.deleteTitle'),
        message: t(entry.kind === 'sliced' ? 'files.deleteText' : 'slicer.files.deleteText', { name: entry.name }),
      },
      onPress: async () => {
        await (entry.kind === 'sliced' ? deleteSliced : deleteModel)(entry.id).catch((failure: unknown) =>
          setError(errorText(failure, language)),
        );
        await reload();
      },
    },
  ];

  const kind = (entry: LibraryEntry) => {
    if (entry.kind === 'sliced') return t('slicer.files.sliced');
    return entry.colors > 1 ? t('slicer.files.colored', { number: entry.colors }) : t('slicer.files.model');
  };

  const columns: DataTableColumn<LibraryEntry>[] = [
    {
      id: 'name',
      header: t('slicer.files.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (entry) => entry.name,
      cell: (entry) => (
        <span className="pr:flex pr:flex-col pr:sm:min-w-40">
          <span className="pr:wrap-anywhere">{entry.name}</span>
          <span className="pr:text-xs pr:text-muted">{kind(entry)}</span>
        </span>
      ),
    },
    {
      id: 'printers',
      header: t('slicer.files.printers'),
      cell: (entry) => <StandingChips printers={entry.printers} />,
    },
    ...(entries.data?.some((entry) => entry.owner)
      ? [
          {
            id: 'owner',
            header: t('slicer.files.owner'),
            sortable: true,
            searchable: true,
            sortValue: (entry: LibraryEntry) => entry.owner,
            cell: (entry: LibraryEntry) => entry.owner ?? '–',
          },
        ]
      : []),
    {
      id: 'used',
      header: t('slicer.files.used'),
      sortable: true,
      sortValue: (entry) => entry.lastUsedAt,
      cell: (entry) => formatDate(entry.lastUsedAt),
    },
    {
      id: 'actions',
      header: <TableActionsColumnHeader />,
      isActions: true,
      cell: (entry) => <TableRowActions itemName={entry.name} actions={actionsOf(entry)} />,
    },
  ];

  // Sorted, filtered and paged here rather than by the table: the cards of a phone show the same page of it.
  const state = useTableUrlState({ prefix: 'files', filters, defaultSort: NEWEST });
  const found = filterRows(entries.data ?? [], columns, state.debouncedQuery).filter((entry) =>
    filters.every((filter) => {
      if (filter.kind === 'custom') return true;
      const value = state.filters[filter.id] ?? filter.defaultValue;
      // "All printers" hides nothing; "Mine" does.
      const hidesNothing = value === filter.defaultValue && !filter.expandingValues;
      return hidesNothing || !!filter.matches?.(entry, value);
    }),
  );
  const shown = sortRows(found, columns, state.sort, language).slice(
    (state.page - 1) * PAGE_SIZE,
    state.page * PAGE_SIZE,
  );
  const hrefOf = (entry: LibraryEntry) => (entry.kind === 'model' ? slicerPath(entry.id, printerId, from) : undefined);

  const data = overview.data;
  return (
    <div className="pr:flex pr:flex-col pr:gap-4" data-cy="printers-slicer-files">
      <PageHeader
        title={t('slicer.title')}
        subtitle={t('slicer.subtitle')}
        backTo={from === null ? undefined : `/resources/${from}`}
        noMargin
      />
      {overview.isError && !data && <StatusAlert status="danger" title={errorText(overview.error, language)} />}
      {data && !data.available && data.offered && <StatusAlert status="warning" title={t('slicer.unavailable')} />}
      {data && !data.printers.some((printer) => printer.slices) && (
        <StatusAlert status="warning" title={t(data.manager ? 'slicer.setUp' : 'slicer.noPrinter')}>
          {data.manager && (
            <Link className="pr:underline" to="/devices">
              {t('slicer.openDevices')}
            </Link>
          )}
        </StatusAlert>
      )}
      {entries.data && <RefreshNotice error={entries.error} />}
      <DataTable
        aria-label={t('slicer.files.title')}
        columns={columns}
        mode="server"
        state={state}
        rows={entries.data && shown}
        totalItems={found.length}
        getRowId={rowId}
        smallScreenContent={
          <LibraryCards
            entries={shown}
            hrefOf={hrefOf}
            detailsOf={(entry) => [kind(entry), entry.owner, formatDate(entry.lastUsedAt)].filter(Boolean).join(' · ')}
            actionsOf={actionsOf}
            onOpen={change}
          />
        }
        isLoading={entries.isLoading || overview.isLoading}
        search
        filters={filters}
        pageSize={PAGE_SIZE}
        getRowHref={hrefOf}
        rowProps={(entry) => ({ onAction: () => change(entry) })}
        dependencies={[printerId, from]}
        error={
          entries.isError && !entries.data
            ? { title: errorText(entries.error, language), onRetry: () => void entries.refetch() }
            : null
        }
        emptyMessage={t('slicer.files.empty')}
        toolbar={
          <UploadModelButton label={t('slicer.files.upload')} printers={printers} printerId={printerId} from={from} />
        }
      />
      {asked && (
        <SlicedPrintersDialog
          file={asked}
          onSaved={async () => {
            setAsked(null);
            await reload();
          }}
          onClose={() => setAsked(null)}
        />
      )}
      <StatusDialog
        isOpen={error !== null}
        onClose={() => setError(null)}
        status="error"
        title={t('slicer.files.failed')}
      >
        {error}
      </StatusDialog>
    </div>
  );
}
