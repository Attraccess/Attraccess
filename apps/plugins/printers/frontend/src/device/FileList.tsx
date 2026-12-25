// The files kept for one printer. People see their own, managers everyone's.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DataTable,
  TableActionsColumnHeader,
  TableRowActions,
  type DataTableColumn,
} from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import { deleteFile, fetchFiles, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { formatDuration, formatGrams } from '../shared/format';
import { UploadButton } from '../shared/UploadButton';

export function FileList({ deviceId }: { deviceId: string }) {
  const { t, language } = usePrinterTranslations();
  const id = Number(deviceId);
  const client = useQueryClient();
  const files = useQuery({ queryKey: ['printers', 'files', id], queryFn: () => fetchFiles(id) });
  const reload = () => client.invalidateQueries({ queryKey: ['printers', 'files', id] });

  const columns: DataTableColumn<PrinterFile>[] = [
    {
      id: 'name',
      header: t('files.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (file) => file.name,
      cell: (file) => <span className="pr:block pr:min-w-40 pr:break-words">{file.name}</span>,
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
      cell: (file) => new Date(file.createdAt).toLocaleDateString(language),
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
              confirm: { title: t('files.deleteTitle'), message: t('files.deleteText', { name: file.name }) },
              onPress: async () => {
                await deleteFile(id, file.id);
                await reload();
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <DataTable
      aria-label={t('tabs.files')}
      columns={columns}
      rows={files.data}
      isLoading={files.isLoading}
      search
      pageSize={10}
      urlPrefix="files"
      defaultSort={{ column: 'uploaded', direction: 'descending' }}
      error={files.isError ? { title: errorText(files.error, language), onRetry: () => void files.refetch() } : null}
      emptyMessage={t('files.empty')}
      toolbar={<UploadButton printerId={id} onUploaded={reload} />}
      data-cy="printers-files"
    />
  );
}
