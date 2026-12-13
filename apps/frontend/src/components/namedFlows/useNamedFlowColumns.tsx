// Columns of a list of named flows: name, enabled switch, node count and the row actions
// FEATURE: the global flows list and a resource's flows list look and behave alike
import { Chip } from '@heroui/react';
import { PencilIcon, Trash2Icon, WorkflowIcon, WrenchIcon } from 'lucide-react';
import {
  DataTableColumn,
  LabeledSwitch,
  TableActionsColumnHeader,
  TableRowActions,
} from '@attraccess/plugins-frontend-ui';
import type { ListedFlow } from './types';
import { useNamedFlowTranslations } from './useNamedFlowTranslations';

interface NamedFlowColumnsOptions {
  /** Prefix of the `data-cy` attributes, e.g. `global-flow`. */
  dataCy: string;
  savingFlowIds: ReadonlySet<number>;
  onSetEnabled: (flowId: number, enabled: boolean) => void;
  onOpen: (flowId: number) => void;
  onEditDetails: (flow: ListedFlow) => void;
  onDelete: (flowId: number) => Promise<unknown>;
}

export function useNamedFlowColumns(options: NamedFlowColumnsOptions): DataTableColumn<ListedFlow>[] {
  const { dataCy, savingFlowIds, onSetEnabled, onOpen, onEditDetails, onDelete } = options;
  const { t } = useNamedFlowTranslations();

  return [
    {
      id: 'name',
      header: t('columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (flow) => flow.name,
      searchValue: (flow) => [flow.name, flow.description],
      cell: (flow) => (
        <div className="flex min-w-40 flex-col">
          {/* A long word must wrap, or it pushes the switch and the node count out of view. */}
          <span className="font-medium wrap-anywhere">{flow.name}</span>
          {flow.stopped && (
            <Chip
              color="danger"
              variant="soft"
              size="sm"
              className="self-start"
              data-cy={`${dataCy}-stopped-${flow.id}`}
            >
              {t('stopped')}
            </Chip>
          )}
          {flow.description && <span className="text-sm text-muted wrap-anywhere">{flow.description}</span>}
        </div>
      ),
    },
    {
      id: 'enabled',
      header: t('columns.enabled'),
      sortable: true,
      sortValue: (flow) => flow.enabled,
      cell: (flow) => (
        <LabeledSwitch
          aria-label={t('toggle', { name: flow.name })}
          isSelected={flow.enabled}
          isDisabled={savingFlowIds.has(flow.id)}
          onChange={(enabled) => onSetEnabled(flow.id, enabled)}
          data-cy={`${dataCy}-toggle-${flow.id}`}
        />
      ),
    },
    {
      id: 'nodes',
      header: t('columns.nodes'),
      sortable: true,
      // The nodes of a stopped flow are kept apart until it is repaired: 0 would look as if they were gone.
      sortValue: (flow) => (flow.stopped ? null : flow.nodeCount),
      cell: (flow) => (flow.stopped ? '—' : flow.nodeCount),
    },
    {
      id: 'actions',
      header: <TableActionsColumnHeader />,
      isActions: true,
      cell: (flow) => (
        <TableRowActions
          itemName={flow.name}
          actions={[
            {
              key: 'open',
              label: t(flow.stopped ? 'repairTooltip' : 'editTooltip'),
              icon: flow.stopped ? WrenchIcon : WorkflowIcon,
              onPress: () => onOpen(flow.id),
              'data-cy': `${dataCy}-edit-${flow.id}`,
            },
            {
              key: 'details',
              label: t('editDetailsTooltip'),
              icon: PencilIcon,
              onPress: () => onEditDetails(flow),
              'data-cy': `${dataCy}-details-${flow.id}`,
            },
            {
              key: 'delete',
              label: t('deleteTooltip'),
              icon: Trash2Icon,
              tone: 'danger',
              onPress: () => onDelete(flow.id),
              confirm: {
                title: t('deleteTitle'),
                message: t('deleteConfirmation', { name: flow.name }),
                confirmLabel: t('deleteAction'),
                cancelLabel: t('cancel'),
                'data-cy': `${dataCy}s-delete-dialog`,
                confirmDataCy: `${dataCy}s-delete-confirm`,
              },
              'data-cy': `${dataCy}-delete-${flow.id}`,
            },
          ]}
        />
      ),
    },
  ];
}
