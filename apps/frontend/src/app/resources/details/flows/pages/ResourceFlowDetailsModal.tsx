import { useNavigate } from 'react-router-dom';
import { ApiError, useCreateResourceFlow, useUpdateResourceFlow } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import { FlowDetailsFormModal } from '../../../../../components/namedFlows/FlowDetailsFormModal';
import type { FlowDetails, NamedFlow } from '../../../../../components/namedFlows/types';
import { flowEditorPath } from '../flowOwner';
import { useRefreshResourceFlows } from './useRefreshResourceFlows';
import { useResourceFlowsTranslations } from './useResourceFlowsTranslations';

interface Props {
  resourceId: number;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  flow?: Pick<NamedFlow, 'id' | 'name' | 'description'>;
}

/** Creates a flow of the resource, or edits the name and description of the given one. */
export function ResourceFlowDetailsModal({ resourceId, isOpen, onOpenChange, flow }: Readonly<Props>) {
  const { t, tExists } = useResourceFlowsTranslations();
  const navigate = useNavigate();
  const toast = useToastMessage();
  const refresh = useRefreshResourceFlows(resourceId);

  const onError = (error: unknown) => {
    toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    // The flow may be gone or changed elsewhere, so the list is read again.
    refresh();
  };

  const create = useCreateResourceFlow(undefined, {
    onSuccess: (created) => {
      refresh();
      onOpenChange(false);
      navigate(flowEditorPath({ resourceId, flowId: created.id }));
    },
    onError,
  });
  const update = useUpdateResourceFlow(undefined, {
    onSuccess: (updated) => {
      refresh(updated.id);
      onOpenChange(false);
    },
    onError,
  });

  const submit = (details: FlowDetails) => {
    // An emptied description has to be sent as null, otherwise the old text would stay.
    if (flow) update.mutate({ path: { resourceId, flowId: flow.id }, body: details });
    else {
      create.mutate({
        path: { resourceId },
        body: { name: details.name, description: details.description ?? undefined },
      });
    }
  };

  return (
    <FlowDetailsFormModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      flow={flow}
      createTitle={t('list.createdModalTitle')}
      isPending={create.isPending || update.isPending}
      onSubmit={submit}
      dataCy="resource-flows"
    />
  );
}
