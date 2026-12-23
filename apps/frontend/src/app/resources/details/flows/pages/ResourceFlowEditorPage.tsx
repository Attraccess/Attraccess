import { useCallback, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, Spinner, useOverlayState } from '@heroui/react';
import { AlertStatusIcon } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  ResourceType,
  useGetOneResourceById,
  useGetResourceFlow,
  useUpdateResourceFlow,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import { FlowEditorHeader } from '../../../../../components/namedFlows/FlowEditorHeader';
import { FlowEditor } from '../FlowEditor';
import type { EditorState } from '../editorBridge';
import { EditorModeDialogs } from '../simpleMode/EditorModeDialogs';
import { SimpleFlowWizard } from '../simpleMode/SimpleFlowWizard';
import { MissingNodeNoticeProvider } from '../MissingNodeNoticeProvider';
import { useEditorModeSwitch } from '../simpleMode/useEditorModeSwitch';
import { useSimpleModeTranslations } from '../simpleMode/useSimpleModeTranslations';
import { ResourceFlowDetailsModal } from './ResourceFlowDetailsModal';
import { useRefreshResourceFlows } from './useRefreshResourceFlows';
import { useResourceFlowsTranslations } from './useResourceFlowsTranslations';
import { FlowEditSessionContext } from '../editSession/flowEditSessionContext';
import { FlowEditModeBar } from '../editSession/FlowEditModeBar';
import { useFlowEditSessionState } from '../editSession/useFlowEditSessionState';

const isId = (value: number) => Number.isInteger(value) && value > 0;

/** The editor of one flow of a resource, with the flow's name and on/off switch in the header. */
export function ResourceFlowEditorPage() {
  const params = useParams();
  const resourceId = Number(params.id);
  const flowId = Number(params.flowId);
  const { t, tExists } = useResourceFlowsTranslations();
  const { t: tSimple } = useSimpleModeTranslations();
  const toast = useToastMessage();
  const detailsModal = useOverlayState();
  const refresh = useRefreshResourceFlows(resourceId);
  const listPath = `/resources/${resourceId}/flows`;

  const { data: flow, isError } = useGetResourceFlow({ path: { resourceId, flowId } }, undefined, {
    enabled: isId(resourceId) && isId(flowId),
  });

  const update = useUpdateResourceFlow(undefined, {
    onSuccess: () => refresh(flowId),
    onError: (error) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
  });

  // Only flows of machines have a simple mode. A stopped flow is repaired on the canvas first.
  const { data: resource, isPending: isResourceLoading } = useGetOneResourceById(
    { path: { id: resourceId } },
    undefined,
    {
      enabled: isId(resourceId),
    },
  );
  // A stored graph that the wizard cannot show opens the canvas at once, whether or not the server takes the switch.
  const [notFittingFlowId, setNotFittingFlowId] = useState<number | null>(null);
  const hasSimpleMode = resource?.type === ResourceType.MACHINE && flow?.stopped == null;
  const isSimple = hasSimpleMode && flow?.editorMode === 'simple' && notFittingFlowId !== flowId;
  const bridge = useRef<EditorState | null>(null);
  const owner = useMemo(() => ({ kind: 'resource' as const, resourceId, flowId }), [resourceId, flowId]);
  const onModeChanged = useCallback(() => {
    setNotFittingFlowId(null);
    refresh(flowId);
  }, [refresh, flowId]);
  const modeSwitch = useEditorModeSwitch({ owner, bridge, onChanged: onModeChanged });
  const editSession = useFlowEditSessionState(owner, isId(resourceId) && isId(flowId));
  // Discarded changes: the editor starts again from the saved flow.
  const [editorKey, setEditorKey] = useState(0);
  const discardEdits = useCallback(() => setEditorKey((key) => key + 1), []);
  const { mutate: setAdvanced } = update;
  const onNotFitting = useCallback(() => {
    setNotFittingFlowId(flowId);
    toast.info({ title: tSimple('mode.notFitting.title'), description: tSimple('mode.notFitting.description') });
    setAdvanced({ path: { resourceId, flowId }, body: { editorMode: 'advanced' } });
  }, [setAdvanced, resourceId, flowId, toast, tSimple]);

  // A failed background refetch keeps the loaded flow, so the editor and its unsaved edits stay.
  if ((isError && !flow) || !isId(resourceId) || !isId(flowId)) {
    return (
      <Alert status="danger" data-cy="resource-flow-load-error">
        <AlertStatusIcon status="danger" />
        <AlertContent>
          <AlertDescription>
            {t('editor.loadError')}{' '}
            <Link className="underline" to={listPath}>
              {t('editor.backToList')}
            </Link>
          </AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  // The resource says whether there is a wizard: until it is known, neither the wizard nor the canvas is shown.
  if (!flow || (isResourceLoading && isId(resourceId))) {
    return (
      <div className="flex items-center justify-center p-8">
        <Spinner color="accent" />
      </div>
    );
  }

  return (
    <FlowEditSessionContext.Provider value={editSession}>
      <div className="flex min-h-full flex-col gap-4" data-cy="resource-flow-editor">
        <FlowEditorHeader
          flow={flow}
          backTo={listPath}
          isSaving={update.isPending}
          modeSwitch={
            hasSimpleMode
              ? {
                  isAdvanced: !isSimple,
                  // Switching may save the flow, which only edit mode may.
                  isDisabled: modeSwitch.isBusy || update.isPending || editSession.readOnly,
                  onChange: (isAdvanced) => modeSwitch.request(isAdvanced ? 'advanced' : 'simple'),
                }
              : undefined
          }
          onEnabledChange={(enabled) => update.mutate({ path: { resourceId, flowId }, body: { enabled } })}
          onEditDetails={detailsModal.open}
          dataCy="resource-flow"
        />
        <ResourceFlowDetailsModal
          resourceId={resourceId}
          isOpen={detailsModal.isOpen}
          onOpenChange={detailsModal.setOpen}
          flow={flow}
        />
        <FlowEditModeBar bridge={bridge} onDiscarded={discardEdits} />
        {/* On short screens the canvas keeps a usable height and the page scrolls: with less, the toolbar fills it. */}
        <div className="relative min-h-80 flex-1">
          <MissingNodeNoticeProvider>
            {isSimple ? (
              // The wizard reads the saved flow once: it starts again when someone else saved the flow meanwhile.
              <SimpleFlowWizard
                key={`${editorKey}:${editSession.canvasRevision}`}
                owner={owner}
                bridge={bridge}
                onNotFitting={onNotFitting}
              />
            ) : (
              <div className="absolute inset-0">
                <FlowEditor key={editorKey} owner={owner} stopped={flow.stopped} bridge={bridge} />
              </div>
            )}
          </MissingNodeNoticeProvider>
        </div>
        <EditorModeDialogs
          owner={owner}
          dialog={modeSwitch.dialog}
          onConfirm={modeSwitch.confirm}
          onCancel={modeSwitch.cancel}
        />
      </div>
    </FlowEditSessionContext.Provider>
  );
}
