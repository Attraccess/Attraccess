import { useCallback, useMemo, useRef, useState } from 'react';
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
import type { EditorState } from '../resources/details/flows/editorBridge';
import { FlowEditSessionContext } from '../resources/details/flows/editSession/flowEditSessionContext';
import { FlowEditModeBar } from '../resources/details/flows/editSession/FlowEditModeBar';
import { useFlowEditSessionState } from '../resources/details/flows/editSession/useFlowEditSessionState';

export function GlobalFlowEditorPage() {
  const { hasPermission } = useAuth();
  const { t, tExists } = useGlobalFlowsTranslations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { flowId: flowIdParam } = useParams();
  const flowId = Number(flowIdParam);
  const detailsModal = useOverlayState();
  const isValidId = Number.isInteger(flowId) && flowId > 0;
  const owner = useMemo(() => ({ kind: 'global' as const, flowId }), [flowId]);
  const bridge = useRef<EditorState | null>(null);
  const editSession = useFlowEditSessionState(owner, isValidId && hasPermission('resources.update'));
  // Discarded changes: the editor starts again from the saved flow.
  const [editorKey, setEditorKey] = useState(0);
  const discardEdits = useCallback(() => setEditorKey((key) => key + 1), []);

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
    <FlowEditSessionContext.Provider value={editSession}>
      <div className="flex min-h-full flex-col gap-4" data-cy="global-flow-editor">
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
        <FlowEditModeBar bridge={bridge} onDiscarded={discardEdits} />
        {/* On short screens the canvas keeps a usable height and the page scrolls: with less, the toolbar fills it. */}
        <div className="relative min-h-80 flex-1">
          <div className="absolute inset-0">
            <FlowEditor key={editorKey} owner={owner} stopped={flow.stopped} bridge={bridge} />
          </div>
        </div>
      </div>
    </FlowEditSessionContext.Provider>
  );
}
