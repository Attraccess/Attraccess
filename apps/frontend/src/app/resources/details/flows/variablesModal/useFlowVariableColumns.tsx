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
  const { t, tExists } = useTranslations({ en, de });
  const typeLabel = (row: FlowVariableDto) => {
    const type = String(row.valueType);
    return tExists(`editor.types.${type}`) ? t(`editor.types.${type}`) : type;
  };
  const formatDateTime = useDateTimeFormatter({ showSeconds: false });

  const columns: DataTableColumn<FlowVariableDto>[] = [
    {
      id: 'key',
      header: t('table.key'),
      isRowHeader: true,
      searchable: true,
      cellClassName: 'min-w-24',
      // The scope and type sit under the key: columns of them would push the value out of a narrow dialog.
      cell: (row) => (
        <div className="flex flex-col items-start gap-1">
          <span className="font-mono wrap-anywhere">{row.key}</span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Chip size="sm" variant="soft">
              {t(`tabs.${row.scope}`)}
            </Chip>
            <span className="text-xs text-muted" data-cy="flow-variable-type">
              {typeLabel(row)}
            </span>
          </div>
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
            {/* The time of the last change sits here: the dialog is too narrow for a column of it. */}
            <p className="text-xs text-muted">{t('table.updated', { updated: formatDateTime(row.updatedAt) })}</p>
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
