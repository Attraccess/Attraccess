// Columns of the flow variables table: key, type, value preview, last update and the row actions
// FEATURE: flow variables can be listed, edited and deleted
import { Chip, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { Pencil, Trash2 } from 'lucide-react';
import { FlowVariableDto } from '@attraccess/react-query-client';
import {
  DataTableColumn,
  TableRowActions,
  useDateTimeFormatter,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { fullValue, previewValue } from './variableValue';
import de from './de.json';
import en from './en.json';

interface FlowVariableColumnsOptions {
  onEdit: (row: FlowVariableDto) => void;
  onDelete: (row: FlowVariableDto) => unknown;
}

/** Unsortable: the variables are being edited in place. */
export function useFlowVariableColumns({ onEdit, onDelete }: FlowVariableColumnsOptions) {
  const { t } = useTranslations({ en, de });
  const formatDateTime = useDateTimeFormatter({ showSeconds: false });

  const columns: DataTableColumn<FlowVariableDto>[] = [
    { id: 'key', header: t('table.key'), isRowHeader: true, cellClassName: 'font-mono', cell: (row) => row.key },
    { id: 'scope', header: t('table.scope'), cell: (row) => <Chip variant="soft">{t(`tabs.${row.scope}`)}</Chip> },
    { id: 'type', header: t('table.type'), cell: (row) => <Chip variant="soft">{String(row.valueType)}</Chip> },
    {
      id: 'value',
      header: t('table.value'),
      cell: (row) => (
        <Tooltip>
          <TooltipTrigger>
            <span className="font-mono text-sm">{previewValue(row.value as unknown)}</span>
          </TooltipTrigger>
          <TooltipContent>
            <pre className="max-w-md whitespace-pre-wrap">{fullValue(row.value as unknown)}</pre>
          </TooltipContent>
        </Tooltip>
      ),
    },
    {
      id: 'updated',
      header: t('table.updated'),
      cellClassName: 'text-sm text-default-500',
      cell: (row) => formatDateTime(row.updatedAt),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (row) => (
        <TableRowActions
          itemName={row.key}
          actions={[
            { key: 'edit', label: t('actions.edit'), icon: Pencil, onPress: () => onEdit(row) },
            {
              key: 'delete',
              label: t('actions.delete'),
              icon: Trash2,
              tone: 'danger',
              onPress: () => onDelete(row),
              confirm: {
                title: t('actions.confirmDelete'),
                message: t('actions.confirmDeleteMessage', { key: row.key }),
              },
            },
          ]}
        />
      ),
    },
  ];
  return columns;
}
