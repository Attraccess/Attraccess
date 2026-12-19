import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, AlertContent, AlertDescription, Spinner, useOverlayState } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { AlertStatusIcon, DataTable, PageHeader } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  UseGetGlobalFlowCanvasKeyFn,
  UseGetGlobalFlowKeyFn,
  useDeleteGlobalFlow,
  useListGlobalFlows,
  useListGlobalFlowsKey,
  useUpdateGlobalFlow,
} from '@attraccess/react-query-client';
import { useAuth } from '../../hooks/useAuth';
import { useToastMessage } from '../../components/toastProvider';
import { GlobalFlowDetailsModal } from './GlobalFlowDetailsModal';
import { useGlobalFlowsTranslations } from './useGlobalFlowsTranslations';
import { StoppedFlowsAlert } from '../../components/namedFlows/StoppedFlowsAlert';
import type { ListedFlow } from '../../components/namedFlows/types';
import { useNamedFlowColumns } from '../../components/namedFlows/useNamedFlowColumns';
import { useNamedFlowTranslations } from '../../components/namedFlows/useNamedFlowTranslations';
import { useSavingFlowIds } from '../../components/namedFlows/useSavingFlowIds';
import { flowEditorPath } from '../resources/details/flows/flowOwner';

export function GlobalFlowsListPage() {
  const { hasPermission } = useAuth();
  const { t, tExists } = useGlobalFlowsTranslations();
  const { t: tFlow } = useNamedFlowTranslations();
  const navigate = useNavigate();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const createModal = useOverlayState();
  const [flowToEdit, setFlowToEdit] = useState<ListedFlow | null>(null);
  const editModal = useOverlayState();

  const { data: flows, isLoading, isError } = useListGlobalFlows();

  const refresh = () => queryClient.invalidateQueries({ queryKey: [useListGlobalFlowsKey] });
  const onError = (error: unknown) =>
    toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });

  // Only the row being saved is locked, the other switches stay usable.
  const { savingFlowIds, markSaving } = useSavingFlowIds();
  const update = useUpdateGlobalFlow(undefined, {
    onSuccess: refresh,
    onError,
    onSettled: (_data, _error, variables) => markSaving(variables.path.flowId, false),
  });
  const setEnabled = (flowId: number, enabled: boolean) => {
    markSaving(flowId, true);
    update.mutate({ path: { flowId }, body: { enabled } });
  };
  const remove = useDeleteGlobalFlow(undefined, {
    onSuccess: (_data, { path }) => {
      // Going back in the browser must not show the deleted flow from the cache.
      queryClient.removeQueries({ queryKey: UseGetGlobalFlowKeyFn({ path }) });
      queryClient.removeQueries({ queryKey: UseGetGlobalFlowCanvasKeyFn({ path }) });
      void refresh();
      toast.success({ title: tFlow('deleted') });
    },
    onError,
  });

  const columns = useNamedFlowColumns({
    dataCy: 'global-flow',
    savingFlowIds,
    onSetEnabled: setEnabled,
    onOpen: (flowId) => navigate(flowEditorPath({ resourceId: null, flowId })),
    onEditDetails: (flow) => {
      setFlowToEdit(flow);
      editModal.open();
    },
    onDelete: (flowId) => remove.mutateAsync({ path: { flowId } }),
  });

  if (!hasPermission('resources.update')) {
    return <Navigate to="/" />;
  }

  return (
    <div data-cy="global-flows-page">
      <PageHeader
        title={t('list.title')}
        subtitle={t('list.subtitle')}
        actions={[
          {
            key: 'create-flow',
            label: t('list.create'),
            icon: <PlusIcon size={16} />,
            variant: 'primary',
            onPress: createModal.open,
            dataCy: 'global-flows-create-button',
          },
        ]}
      />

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
        <div className="flex flex-col gap-4">
          <StoppedFlowsAlert flows={flows ?? []} pathOf={(flowId) => flowEditorPath({ resourceId: null, flowId })} />
          <DataTable
            aria-label={t('list.tableLabel')}
            columns={columns}
            rows={flows}
            getRowHref={(flow) => flowEditorPath({ resourceId: null, flowId: flow.id })}
            search
            dependencies={[savingFlowIds]}
            emptyMessage={t('list.empty')}
          />
        </div>
      )}

      <GlobalFlowDetailsModal isOpen={createModal.isOpen} onOpenChange={createModal.setOpen} />
      <GlobalFlowDetailsModal
        isOpen={editModal.isOpen}
        onOpenChange={editModal.setOpen}
        flow={flowToEdit ?? undefined}
      />
    </div>
  );
}
