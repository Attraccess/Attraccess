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
    {
      id: 'key',
      header: t('table.key'),
      isRowHeader: true,
      searchable: true,
      cellClassName: 'min-w-24',
      // The scope sits under the key: a column of it would push the value out of a narrow dialog.
      cell: (row) => (
        <div className="flex flex-col items-start gap-1">
          <span className="font-mono wrap-anywhere">{row.key}</span>
          <Chip size="sm" variant="soft">
            {t(`tabs.${row.scope}`)}
          </Chip>
        </div>
      ),
    },
    {
      id: 'value',
      header: t('table.value'),
      cell: (row) => (
        <Tooltip>
          <TooltipTrigger>
            <span className="font-mono text-sm">{previewValue(row.value as unknown)}</span>
          </TooltipTrigger>
          <TooltipContent>
            {/* The type and the time of the last change sit here: the dialog is too narrow for columns of them. */}
            <p className="text-xs text-muted">
              {t('table.typeAndUpdated', { type: String(row.valueType), updated: formatDateTime(row.updatedAt) })}
            </p>
            <pre className="max-w-md whitespace-pre-wrap">{fullValue(row.value as unknown)}</pre>
          </TooltipContent>
        </Tooltip>
      ),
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
