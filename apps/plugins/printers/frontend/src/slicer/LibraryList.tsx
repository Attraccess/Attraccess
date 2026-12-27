// The files of the slicer page: each with where it stands on the printers, and uploading a new one.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DataTable,
  PageHeader,
  StatusDialog,
  TableActionsColumnHeader,
  TableRowActions,
  useDateTimeFormatter,
  useTableUrlState,
  type DataTableColumn,
  type DataTableSort,
  type TableRowAction,
} from '@attraccess/plugins-frontend-ui';
import { PrinterIcon, Trash2Icon } from 'lucide-react';
import type { LibraryEntry, SlicedFileView } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { LibraryCards } from './LibraryCards';
import { LibraryNotices } from './LibraryNotices';
import { LibrarySort } from './LibrarySort';
import { libraryFilters, libraryPage } from './libraryPage';
import { AWAY_MS, libraryKey, slicerOverviewKey } from './projectCache';
import { SlicedPrintersDialog } from './SlicedPrintersDialog';
import { StandingChips } from './StandingChips';
import { deleteModel, deleteSliced, fetchLibrary, fetchOverview, fetchSliced, slicerPath } from './slicerApi';
import { UploadModelButton } from './UploadModelButton';

/** How soon to look again while something is being sliced. */
const BUSY_MS = 3000;

const PAGE_SIZE = 10;
/** Columns a narrow window has no room for: what they say stands under the name there. */
const WIDE_ONLY = 'pr:hidden pr:lg:table-cell';
const NEWEST: DataTableSort = { column: 'used', direction: 'descending' };

/** Sliced files and models count separately, so their ids can be the same. */
const rowId = (entry: LibraryEntry) => `${entry.kind}-${entry.id}`;

export function LibraryList({ printerId, from }: { printerId: number | null; from: number | null }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const formatDate = useDateTimeFormatter({ showTime: false });
  const overview = useQuery({
    queryKey: slicerOverviewKey,
    queryFn: fetchOverview,
    refetchInterval: ({ state: { data } }) => (data?.offered && !data.available ? AWAY_MS : false),
  });
  const manager = !!overview.data?.manager;
  const userId = overview.data?.userId;
  const entries = useQuery({
    queryKey: [...libraryKey, manager],
    queryFn: () => fetchLibrary(manager),
    enabled: !!overview.data,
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
  // Without a printer of one's own there is none to choose, and nothing that would take an upload.
  const hasPrinter = printers.length > 0;
  const slices = printers.some((printer) => printer.slices);
  const emptyOf = (entry: LibraryEntry) => {
    if (entry.kind === 'sliced') return hasPrinter && entry.unassigned ? 'unassigned' : 'noPrinter';
    return slices ? 'none' : 'noPrinter';
  };
  const uploads = hasPrinter && !!overview.data?.configured;

  const filters = libraryFilters({ t, printers, entries: entries.data ?? [], manager, userId });

  const actionsOf = (entry: LibraryEntry): TableRowAction[] => [
    ...(entry.kind === 'sliced' && hasPrinter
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

  const hasOwners = !!entries.data?.some((entry) => entry.owner);
  // Without a least width a long file name takes the room, and the printers' chips stack up in what is left. With the
  // person as a further column there is room for the wider one only on a large window.
  const printersWidth = `pr:sm:min-w-44 ${hasOwners ? 'pr:xl:min-w-60' : 'pr:lg:min-w-60'}`;

  const columns: DataTableColumn<LibraryEntry>[] = [
    {
      id: 'name',
      header: t('slicer.files.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (entry) => entry.name,
      cell: (entry) => (
        <span className="pr:flex pr:flex-col pr:sm:min-w-32 pr:xl:min-w-40">
          <span className="pr:wrap-anywhere">{entry.name}</span>
          <span className="pr:text-xs pr:text-muted">
            {kind(entry)}
            <span className="pr:lg:hidden">
              {' · '}
              {[entry.owner, formatDate(entry.lastUsedAt)].filter(Boolean).join(' · ')}
            </span>
          </span>
        </span>
      ),
    },
    {
      id: 'printers',
      header: t('slicer.files.printers'),
      cell: (entry) => (
        <div className={printersWidth}>
          <StandingChips printers={entry.printers} empty={emptyOf(entry)} />
        </div>
      ),
    },
    ...(hasOwners
      ? [
          {
            id: 'owner',
            header: t('slicer.files.owner'),
            className: WIDE_ONLY,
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
      className: WIDE_ONLY,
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
  const { total, shown } = libraryPage(entries.data ?? [], { columns, filters, state, language, size: PAGE_SIZE });
  const hrefOf = (entry: LibraryEntry) => (entry.kind === 'model' ? slicerPath(entry.id, printerId, from) : undefined);

  const data = overview.data;
  // Without the overview the files are not even asked for: its failure is the table's.
  const failed = !data && overview.isError ? overview : entries.isError && !entries.data ? entries : null;
  return (
    <div className="pr:flex pr:flex-col pr:gap-4" data-cy="printers-slicer-files">
      <PageHeader
        title={t('slicer.title')}
        subtitle={t('slicer.subtitle')}
        backTo={from === null ? undefined : `/resources/${from}`}
        noMargin
      />
      {data && <LibraryNotices overview={data} />}
      {entries.data && <RefreshNotice error={entries.error} />}
      <DataTable
        aria-label={t('slicer.files.title')}
        columns={columns}
        mode="server"
        state={state}
        rows={entries.data && shown}
        totalItems={total}
        getRowId={rowId}
        smallScreenContent={
          <LibraryCards
            entries={shown}
            hrefOf={hrefOf}
            detailsOf={(entry) => [kind(entry), entry.owner, formatDate(entry.lastUsedAt)].filter(Boolean).join(' · ')}
            actionsOf={actionsOf}
            emptyOf={emptyOf}
            onOpen={hasPrinter ? change : undefined}
          />
        }
        isLoading={entries.isLoading || overview.isLoading}
        search
        filters={filters}
        pageSize={PAGE_SIZE}
        getRowHref={hrefOf}
        rowProps={(entry) => (hasPrinter && entry.kind === 'sliced' ? { onAction: () => change(entry) } : {})}
        dependencies={[printerId, from]}
        error={failed && { title: errorText(failed.error, language), onRetry: () => void failed.refetch() }}
        emptyMessage={t(uploads && slices ? 'slicer.files.empty' : 'files.empty')}
        toolbar={
          <>
            <LibrarySort columns={columns} sort={state.sort} onSort={state.setSort} />
            {uploads && (
              <UploadModelButton
                label={t('slicer.files.upload')}
                printers={printers}
                printerId={printerId}
                from={from}
              />
            )}
          </>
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
