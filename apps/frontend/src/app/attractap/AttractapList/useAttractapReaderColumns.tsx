// Columns of the paired-reader tables: name, firmware, last connection and the row actions
// FEATURE: reader tables sort and filter like every other table
import { Chip } from '@heroui/react';
import { ActivityIcon, ArrowRightIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import {
  DataTableColumn,
  TableRowActions,
  useDateTimeFormatter,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import type { Attractap, AttractapConversionState, AttractapFirmware } from '@attraccess/react-query-client';
import { isBleBridge } from '../bleBridge';
import { ReaderSecurityChips } from '../secureConversion/ReaderSecurityChips';
import de from './de.json';
import en from './en.json';

interface AttractapReaderColumnsOptions {
  firmwares: AttractapFirmware[] | undefined;
  conversion: { readerId: number; state: AttractapConversionState } | null;
  onEdit: (readerId: number) => void;
  onDelete: (readerId: number) => Promise<unknown>;
}

function FirmwareChip({
  reader,
  firmwares,
}: Readonly<{ reader: Attractap; firmwares: AttractapFirmware[] | undefined }>) {
  const latestFirmware = firmwares?.find(
    (firmware) => firmware.name === reader.firmware.name && firmware.variant === reader.firmware.variant,
  );
  if (!latestFirmware || reader.firmware.version === latestFirmware.version) {
    return <Chip>v{reader.firmware.version}</Chip>;
  }
  return (
    <Chip color="warning">
      <span className="whitespace-nowrap">
        v{reader.firmware.version} <ArrowRightIcon size={14} className="inline" /> v{latestFirmware.version}
      </span>
    </Chip>
  );
}

export function useAttractapReaderColumns(options: AttractapReaderColumnsOptions): DataTableColumn<Attractap>[] {
  const { firmwares, conversion, onEdit, onDelete } = options;
  const { t } = useTranslations({ de, en });
  const formatDateTime = useDateTimeFormatter();

  return [
    {
      id: 'name',
      header: t('table.columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (reader) => reader.name,
      cell: (reader) => (
        <>
          {reader.name}
          <ReaderSecurityChips
            reader={reader}
            conversionState={conversion?.readerId === reader.id ? conversion.state : null}
          />
          {isBleBridge(reader) && (
            <>
              <br />
              <Chip
                variant="soft"
                color="accent"
                className="whitespace-nowrap"
                data-cy={`attractap-list-ble-bridge-${reader.id}`}
              >
                {t('bleBridge')}
              </Chip>
            </>
          )}
        </>
      ),
    },
    {
      id: 'type',
      header: t('table.columns.type'),
      sortable: true,
      searchable: true,
      sortValue: (reader) => reader.firmware.name || null,
      searchValue: (reader) => [reader.firmware.name, reader.firmware.variant],
      cellClassName: 'whitespace-nowrap',
      cell: (reader) =>
        reader.firmware.name ? (
          <>
            {reader.firmware.name} ({reader.firmware.variant})
            <br />
            <FirmwareChip reader={reader} firmwares={firmwares} />
          </>
        ) : (
          // A reader paired a moment ago has not reported its firmware yet.
          '–'
        ),
    },
    {
      id: 'lastConnection',
      header: t('table.columns.lastConnection'),
      sortable: true,
      sortValue: (reader) => new Date(reader.lastConnection),
      cellClassName: 'whitespace-nowrap',
      cell: (reader) => formatDateTime(reader.lastConnection),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (reader) => (
        <TableRowActions
          itemName={reader.name}
          actions={[
            {
              key: 'edit',
              label: t('table.actions.editReader'),
              icon: PencilIcon,
              onPress: () => onEdit(reader.id),
              'data-cy': `attractap-list-edit-reader-button-${reader.id}`,
            },
            {
              key: 'diagnostics',
              label: t('table.actions.diagnostics'),
              icon: ActivityIcon,
              href: `/attractap/readers/${reader.id}/diagnostics`,
              'data-cy': `attractap-list-diagnostics-reader-button-${reader.id}`,
            },
            {
              key: 'delete',
              label: t('table.actions.deleteReader'),
              icon: Trash2Icon,
              tone: 'danger',
              onPress: () => onDelete(reader.id),
              confirm: {
                title: t('deleteConfirm.title', { name: reader.name }),
                message: t('deleteConfirm.message'),
                confirmDataCy: `attractap-list-delete-reader-confirm-${reader.id}`,
              },
              'data-cy': `attractap-list-delete-reader-button-${reader.id}`,
            },
          ]}
        />
      ),
    },
  ];
}
