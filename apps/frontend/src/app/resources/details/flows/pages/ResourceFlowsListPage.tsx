import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, AlertContent, AlertDescription, Spinner, useOverlayState } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { AlertStatusIcon, Button, DataTable, EmptyState } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  UseGetResourceFlowCanvasKeyFn,
  UseGetResourceFlowKeyFn,
  useDeleteResourceFlow,
  useListResourceFlows,
  useUpdateResourceFlow,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import { StoppedFlowsAlert } from '../../../../../components/namedFlows/StoppedFlowsAlert';
import type { ListedFlow } from '../../../../../components/namedFlows/types';
import { useNamedFlowColumns } from '../../../../../components/namedFlows/useNamedFlowColumns';
import { useNamedFlowTranslations } from '../../../../../components/namedFlows/useNamedFlowTranslations';
import { useSavingFlowIds } from '../../../../../components/namedFlows/useSavingFlowIds';
import { flowEditorPath } from '../flowOwner';
import { ResourceFlowDetailsModal } from './ResourceFlowDetailsModal';
import { useRefreshResourceFlows } from './useRefreshResourceFlows';
import { useResourceFlowsTranslations } from './useResourceFlowsTranslations';

/** The Flows tab of a resource: its named flows with on/off switch, node count and actions. */
export function ResourceFlowsListPage() {
  const { id } = useParams();
  const resourceId = Number(id);
  const { t, tExists } = useResourceFlowsTranslations();
  const { t: tFlow } = useNamedFlowTranslations();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const createModal = useOverlayState();
  const editModal = useOverlayState();
  const [flowToEdit, setFlowToEdit] = useState<ListedFlow | null>(null);
  const refresh = useRefreshResourceFlows(resourceId);
  const { savingFlowIds, markSaving } = useSavingFlowIds();

  const { data: flows, isLoading, isError } = useListResourceFlows({ path: { resourceId } });

  const onError = (error: unknown) => {
    toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    // The flow may be gone or changed elsewhere, so the list is read again.
    refresh();
  };

  const update = useUpdateResourceFlow(undefined, {
    onSuccess: (updated) => refresh(updated.id),
    onError,
    onSettled: (_data, _error, variables) => markSaving(variables.path.flowId, false),
  });
  const remove = useDeleteResourceFlow(undefined, {
    onSuccess: (_data, { path }) => {
      // Going back in the browser must not show the deleted flow from the cache.
      queryClient.removeQueries({ queryKey: UseGetResourceFlowKeyFn({ path }) });
      queryClient.removeQueries({ queryKey: UseGetResourceFlowCanvasKeyFn({ path }) });
      refresh();
      toast.success({ title: tFlow('deleted') });
    },
    onError,
  });

  const columns = useNamedFlowColumns({
    dataCy: 'resource-flow',
    savingFlowIds,
    onSetEnabled: (flowId, enabled) => {
      markSaving(flowId, true);
      update.mutate({ path: { resourceId, flowId }, body: { enabled } });
    },
    onOpen: (flowId) => navigate(flowEditorPath({ resourceId, flowId })),
    onEditDetails: (flow) => {
      setFlowToEdit(flow);
      editModal.open();
    },
    onDelete: (flowId) => remove.mutateAsync({ path: { resourceId, flowId } }),
  });

  const createButton = (
    <Button variant="primary" onPress={createModal.open} data-cy="resource-flows-create-button">
      <PlusIcon size={16} />
      {t('list.create')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4 p-px" data-cy="resource-flows-page">
      {isLoading ? (
        <div className="flex items-center justify-center p-4">
          <Spinner color="accent" />
        </div>
      ) : isError ? (
        <Alert status="danger">
          <AlertStatusIcon status="danger" />
          <AlertContent>
            <AlertDescription>{t('list.loadError')}</AlertDescription>
          </AlertContent>
        </Alert>
      ) : (
        <>
          <StoppedFlowsAlert flows={flows ?? []} pathOf={(flowId) => flowEditorPath({ resourceId, flowId })} />
          {!!flows?.length && <div className="flex justify-end">{createButton}</div>}
          <DataTable
            aria-label={t('list.tableLabel')}
            columns={columns}
            rows={flows}
            dependencies={[savingFlowIds]}
            rowProps={(flow) => ({ onAction: () => navigate(flowEditorPath({ resourceId, flowId: flow.id })) })}
            emptyContent={
              <div className="flex flex-col items-center gap-2 pb-4">
                <EmptyState message={t('list.empty')} />
                {createButton}
              </div>
            }
          />
        </>
      )}

      <ResourceFlowDetailsModal
        resourceId={resourceId}
        isOpen={createModal.isOpen}
        onOpenChange={createModal.setOpen}
      />
      <ResourceFlowDetailsModal
        resourceId={resourceId}
        isOpen={editModal.isOpen}
        onOpenChange={editModal.setOpen}
        flow={flowToEdit ?? undefined}
      />
    </div>
  );
}
