// Columns of the global flows list: name, enabled switch, node count and the row actions
// FEATURE: the global flows list sorts and filters like every other table
import { PencilIcon, Trash2Icon, WorkflowIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DataTableColumn, LabeledSwitch, TableRowActions } from '@attraccess/plugins-frontend-ui';
import { useGlobalFlowsTranslations } from './useGlobalFlowsTranslations';

export type ListedFlow = {
  id: number;
  name: string;
  description: string | null;
  enabled: boolean;
  nodeCount: number;
};

interface GlobalFlowColumnsOptions {
  savingFlowIds: ReadonlySet<number>;
  onSetEnabled: (flowId: number, enabled: boolean) => void;
  onEditDetails: (flow: ListedFlow) => void;
  onDelete: (flowId: number) => Promise<unknown>;
}

export function useGlobalFlowColumns(options: GlobalFlowColumnsOptions): DataTableColumn<ListedFlow>[] {
  const { savingFlowIds, onSetEnabled, onEditDetails, onDelete } = options;
  const { t } = useGlobalFlowsTranslations();
  const navigate = useNavigate();

  return [
    {
      id: 'name',
      header: t('list.columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (flow) => flow.name,
      searchValue: (flow) => [flow.name, flow.description],
      cell: (flow) => (
        <div className="flex min-w-40 flex-col">
          <span className="font-medium">{flow.name}</span>
          {flow.description && <span className="text-sm text-muted">{flow.description}</span>}
        </div>
      ),
    },
    {
      id: 'enabled',
      header: t('list.columns.enabled'),
      sortable: true,
      sortValue: (flow) => flow.enabled,
      cell: (flow) => (
        <LabeledSwitch
          aria-label={t('list.toggle', { name: flow.name })}
          isSelected={flow.enabled}
          isDisabled={savingFlowIds.has(flow.id)}
          onChange={(enabled) => onSetEnabled(flow.id, enabled)}
          data-cy={`global-flow-toggle-${flow.id}`}
        />
      ),
    },
    {
      id: 'nodes',
      header: t('list.columns.nodes'),
      sortable: true,
      sortValue: (flow) => flow.nodeCount,
      cell: (flow) => flow.nodeCount,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (flow) => (
        <TableRowActions
          itemName={flow.name}
          actions={[
            {
              key: 'open',
              label: t('list.editTooltip'),
              icon: WorkflowIcon,
              onPress: () => navigate(`/devices/flows/${flow.id}`),
              'data-cy': `global-flow-edit-${flow.id}`,
            },
            {
              key: 'details',
              label: t('list.editDetailsTooltip'),
              icon: PencilIcon,
              onPress: () => onEditDetails(flow),
              'data-cy': `global-flow-details-${flow.id}`,
            },
            {
              key: 'delete',
              label: t('list.deleteTooltip'),
              icon: Trash2Icon,
              tone: 'danger',
              onPress: () => onDelete(flow.id),
              confirm: {
                title: t('list.deleteTitle'),
                message: t('list.deleteConfirmation', { name: flow.name }),
                confirmLabel: t('list.deleteAction'),
                cancelLabel: t('list.cancel'),
                'data-cy': 'global-flows-delete-dialog',
                confirmDataCy: 'global-flows-delete-confirm',
              },
              'data-cy': `global-flow-delete-${flow.id}`,
            },
          ]}
        />
      ),
    },
  ];
}
