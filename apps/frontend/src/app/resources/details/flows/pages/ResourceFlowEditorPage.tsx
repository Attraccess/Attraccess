import { Link, useParams } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, Spinner, useOverlayState } from '@heroui/react';
import { AlertStatusIcon } from '@attraccess/plugins-frontend-ui';
import { ApiError, useGetResourceFlow, useUpdateResourceFlow } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import { FlowEditorHeader } from '../../../../../components/namedFlows/FlowEditorHeader';
import { FlowEditor } from '../FlowEditor';
import { ResourceFlowDetailsModal } from './ResourceFlowDetailsModal';
import { useRefreshResourceFlows } from './useRefreshResourceFlows';
import { useResourceFlowsTranslations } from './useResourceFlowsTranslations';

const isId = (value: number) => Number.isInteger(value) && value > 0;

/** The editor of one flow of a resource, with the flow's name and on/off switch in the header. */
export function ResourceFlowEditorPage() {
  const params = useParams();
  const resourceId = Number(params.id);
  const flowId = Number(params.flowId);
  const { t, tExists } = useResourceFlowsTranslations();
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

  if (!flow) {
    return (
      <div className="flex items-center justify-center p-8">
        <Spinner color="accent" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-cy="resource-flow-editor">
      <FlowEditorHeader
        flow={flow}
        backTo={listPath}
        isSaving={update.isPending}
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
      <div className="min-h-0 flex-1">
        <FlowEditor owner={{ kind: 'resource', resourceId, flowId }} stopped={flow.stopped} />
      </div>
    </div>
  );
}
