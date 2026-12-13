import { Navigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, AlertContent, AlertDescription, AlertTitle, Spinner, useOverlayState } from '@heroui/react';
import { AlertStatusIcon } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  UseGetGlobalFlowKeyFn,
  useGetGlobalFlow,
  useListGlobalFlowsKey,
  useUpdateGlobalFlow,
} from '@attraccess/react-query-client';
import { useAuth } from '../../hooks/useAuth';
import { useToastMessage } from '../../components/toastProvider';
import { FlowEditor } from '../resources/details/flows/FlowEditor';
import { FlowEditorHeader } from '../../components/namedFlows/FlowEditorHeader';
import { GlobalFlowDetailsModal } from './GlobalFlowDetailsModal';
import { useGlobalFlowsTranslations } from './useGlobalFlowsTranslations';

export function GlobalFlowEditorPage() {
  const { hasPermission } = useAuth();
  const { t, tExists } = useGlobalFlowsTranslations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { flowId: flowIdParam } = useParams();
  const flowId = Number(flowIdParam);
  const detailsModal = useOverlayState();

  const { data: flow, isError } = useGetGlobalFlow({ path: { flowId } }, undefined, {
    enabled: Number.isInteger(flowId) && flowId > 0,
  });

  const update = useUpdateGlobalFlow(undefined, {
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: UseGetGlobalFlowKeyFn({ path: { flowId } }) });
      void queryClient.invalidateQueries({ queryKey: [useListGlobalFlowsKey] });
    },
    onError: (error) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
  });

  if (!hasPermission('resources.update')) {
    return <Navigate to="/" />;
  }

  // A failed background refetch keeps the loaded flow, so the editor and its unsaved edits stay.
  if ((isError && !flow) || !Number.isInteger(flowId) || flowId <= 0) {
    return (
      <Alert status="danger" data-cy="global-flow-load-error">
        <AlertStatusIcon status="danger" />
        <AlertContent>
          <AlertDescription>{t('editor.loadError')}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  if (!flow) {
    return (
      <div className="flex items-center justify-center p-8">
        <Spinner color="accent" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-cy="global-flow-editor">
      <FlowEditorHeader
        flow={flow}
        backTo="/devices/flows"
        isSaving={update.isPending}
        onEnabledChange={(enabled) => update.mutate({ path: { flowId }, body: { enabled } })}
        onEditDetails={detailsModal.open}
        dataCy="global-flow"
      />
      <GlobalFlowDetailsModal isOpen={detailsModal.isOpen} onOpenChange={detailsModal.setOpen} flow={flow} />
      <Alert status="warning" data-cy="global-flow-notice">
        <AlertStatusIcon status="warning" />
        <AlertContent>
          <AlertTitle>{t('editor.noticeTitle')}</AlertTitle>
          <AlertDescription>{t('editor.notice')}</AlertDescription>
        </AlertContent>
      </Alert>
      <div className="min-h-0 flex-1">
        <FlowEditor owner={{ kind: 'global', flowId }} stopped={flow.stopped} />
      </div>
    </div>
  );
}
