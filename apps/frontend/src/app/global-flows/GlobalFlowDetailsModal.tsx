import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  useCreateGlobalFlow,
  UseGetGlobalFlowKeyFn,
  useListGlobalFlowsKey,
  useUpdateGlobalFlow,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../components/toastProvider';
import { FlowDetailsFormModal } from '../../components/namedFlows/FlowDetailsFormModal';
import type { FlowDetails, NamedFlow } from '../../components/namedFlows/types';
import { flowEditorPath } from '../resources/details/flows/flowOwner';
import { useGlobalFlowsTranslations } from './useGlobalFlowsTranslations';

/** Creates a global flow, or edits the name and description of the given one. */
export function GlobalFlowDetailsModal({
  isOpen,
  onOpenChange,
  flow,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  flow?: Pick<NamedFlow, 'id' | 'name' | 'description'>;
}) {
  const { t, tExists } = useGlobalFlowsTranslations();
  const navigate = useNavigate();
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const onError = (error: unknown) =>
    toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });

  const create = useCreateGlobalFlow(undefined, {
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: [useListGlobalFlowsKey] });
      onOpenChange(false);
      navigate(flowEditorPath({ resourceId: null, flowId: created.id }));
    },
    onError,
  });
  const update = useUpdateGlobalFlow(undefined, {
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: [useListGlobalFlowsKey] });
      void queryClient.invalidateQueries({ queryKey: UseGetGlobalFlowKeyFn({ path: { flowId: updated.id } }) });
      onOpenChange(false);
    },
    onError,
  });

  const submit = (details: FlowDetails) => {
    // An emptied description has to be sent as null, otherwise the old text would stay.
    if (flow) update.mutate({ path: { flowId: flow.id }, body: details });
    else create.mutate({ body: { name: details.name, description: details.description ?? undefined } });
  };

  return (
    <FlowDetailsFormModal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      flow={flow}
      createTitle={t('list.createdModalTitle')}
      isPending={create.isPending || update.isPending}
      onSubmit={submit}
      dataCy="global-flows"
    />
  );
}
