// The files kept for one printer. People see their own, managers everyone's.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DataTable,
  StatusDialog,
  TableActionsColumnHeader,
  TableRowActions,
  useDateTimeFormatter,
  type DataTableColumn,
} from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import { deleteFile, fetchFiles, fetchPrinter, fetchSetup, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { deleteText } from '../shared/deleteText';
import { errorText } from '../shared/errorText';
import { formatDuration, formatGrams } from '../shared/format';
import { RefreshNotice } from '../shared/RefreshNotice';
import { UploadButton } from '../shared/UploadButton';

export function FileList({ deviceId }: { deviceId: string }) {
  const { t, language } = usePrinterTranslations();
  const id = Number(deviceId);
  const client = useQueryClient();
  const files = useQuery({ queryKey: ['printers', 'files', id], queryFn: () => fetchFiles(id) });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Only to name the file types in the file picker: without them every file can be tried.
  const printer = useQuery({ queryKey: ['printers', 'admin', id], queryFn: () => fetchPrinter(id) });
  const setup = useQuery({ queryKey: ['printers', 'setup'], queryFn: fetchSetup });
  const accept = setup.data?.find((driver) => driver.id === printer.data?.driver)?.fileExtensions;
  const reload = () => client.invalidateQueries({ queryKey: ['printers', 'files', id] });

  const columns: DataTableColumn<PrinterFile>[] = [
    {
      id: 'name',
      header: t('files.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (file) => file.name,
      cell: (file) => (
        <span className="pr:flex pr:min-w-40 pr:flex-col">
          <span className="pr:wrap-anywhere">{file.name}</span>
          {file.outdated && (
            <span className="pr:text-xs pr:text-warning">
              {t(file.outdated === 'printer' ? 'files.outdatedPrinter' : 'files.outdated')}
            </span>
          )}
        </span>
      ),
    },
    // The API names the uploader to managers only, who see everybody's files.
    ...(files.data?.some((file) => file.uploader)
      ? [
          {
            id: 'uploader',
            header: t('files.uploader'),
            sortable: true,
            searchable: true,
            sortValue: (file: PrinterFile) => file.uploader?.username,
            cell: (file: PrinterFile) => file.uploader?.username ?? '–',
          },
        ]
      : []),
    {
      id: 'duration',
      header: t('files.duration'),
      sortable: true,
      sortValue: (file) => file.plates[0]?.durationSeconds,
      cell: (file) => {
        const seconds = file.plates[0]?.durationSeconds;
        return <span className="pr:whitespace-nowrap">{seconds ? formatDuration(seconds) : '–'}</span>;
      },
    },
    {
      id: 'material',
      header: t('files.material'),
      sortable: true,
      sortValue: (file) => file.plates[0]?.grams,
      cell: (file) => {
        const grams = file.plates[0]?.grams;
        return (
          <span className="pr:whitespace-nowrap">
            {grams === null || grams === undefined ? '–' : formatGrams(grams, language)}
          </span>
        );
      },
    },
    {
      id: 'uploaded',
      header: t('files.uploaded'),
      sortable: true,
      sortValue: (file) => file.createdAt,
      cell: (file) => formatDate(file.createdAt),
    },
    {
      id: 'actions',
      header: <TableActionsColumnHeader />,
      isActions: true,
      cell: (file) => (
        <TableRowActions
          itemName={file.name}
          actions={[
            {
              key: 'delete',
              label: t('files.delete'),
              icon: Trash2Icon,
              tone: 'danger',
              confirm: { title: t('files.deleteTitle'), message: t(deleteText(file, id), { name: file.name }) },
              onPress: async () => {
                await deleteFile(id, file.id).catch((failure: unknown) => setDeleteError(errorText(failure, language)));
                await reload();
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      {files.data && <RefreshNotice error={files.error} />}
      <DataTable
        aria-label={t('tabs.files')}
        columns={columns}
        rows={files.data}
        isLoading={files.isLoading}
        search
        pageSize={10}
        urlPrefix="files"
        defaultSort={{ column: 'uploaded', direction: 'descending' }}
        error={
          files.isError && !files.data
            ? { title: errorText(files.error, language), onRetry: () => void files.refetch() }
            : null
        }
        emptyMessage={t('files.empty')}
        toolbar={<UploadButton printerId={id} accept={accept} onUploaded={reload} />}
        data-cy="printers-files"
      />
      <StatusDialog
        isOpen={deleteError !== null}
        onClose={() => setDeleteError(null)}
        status="error"
        title={t('files.deleteFailed')}
      >
        {deleteError}
      </StatusDialog>
    </div>
  );
}
