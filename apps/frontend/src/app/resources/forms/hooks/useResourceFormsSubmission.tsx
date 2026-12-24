import { useCallback, useRef, useState } from 'react';
import {
  FormResponseDto,
  FormSubmissionRequestDto,
  resourceFormsGetRequirements,
} from '@attraccess/react-query-client';
import { ResourceFormAction } from '../../../forms/types';
import { ResourceFormsModal } from '../components/ResourceFormsModal';

interface PendingRequest {
  action: ResourceFormAction;
  forms: FormResponseDto[];
  /** Offers to go on without the forms. */
  canSkip: boolean;
  /** The answers, or null when the user skipped the forms. */
  resolve: (value: FormSubmissionRequestDto[] | null) => void;
  reject: (reason?: unknown) => void;
}

/** What the end call sends about the end forms. */
export type EndFormsAnswer = { formSubmissions: FormSubmissionRequestDto[] } | { skipForms: true };

export function useResourceFormsSubmission(resourceId: number) {
  const [pendingRequest, setPendingRequest] = useState<PendingRequest | null>(null);
  // Retain answers until the enclosing usage operation succeeds or the user cancels.
  const drafts = useRef<{
    resourceId: number;
    values: Partial<Record<ResourceFormAction, FormSubmissionRequestDto[]>>;
  }>({
    resourceId,
    values: {},
  });
  const clearFormsDraft = useCallback(() => {
    drafts.current = { resourceId, values: {} };
  }, [resourceId]);

  const askForForms = useCallback(
    async (action: ResourceFormAction, canSkip: boolean): Promise<FormSubmissionRequestDto[] | null> => {
      const forms = await resourceFormsGetRequirements({
        path: { resourceId },
        query: { action },
        throwOnError: true,
      }).then(({ data }) => data);
      if (!forms?.length) {
        return [];
      }

      return new Promise<FormSubmissionRequestDto[] | null>((resolve, reject) => {
        setPendingRequest({ action, forms, canSkip, resolve, reject });
      });
    },
    [resourceId],
  );

  const requestForms = useCallback(
    async (action: ResourceFormAction): Promise<FormSubmissionRequestDto[]> => (await askForForms(action, false)) ?? [],
    [askForForms],
  );

  /**
   * The end forms, which whoever may end another person's session can skip (`canSkip`). Resolves with what the end
   * call sends, or null when the user cancelled the end.
   */
  const requestEndForms = useCallback(
    async ({ canSkip = false }: { canSkip?: boolean } = {}): Promise<EndFormsAnswer | null> => {
      try {
        const formSubmissions = await askForForms('end', canSkip);
        return formSubmissions ? { formSubmissions } : { skipForms: true };
      } catch (error) {
        if ((error as Error).message === 'user_cancelled_forms') return null;
        throw error;
      }
    },
    [askForForms],
  );

  const handleSkip = useCallback(() => {
    pendingRequest?.resolve(null);
    setPendingRequest(null);
  }, [pendingRequest]);

  const handleClose = useCallback(
    (result?: FormSubmissionRequestDto[]) => {
      if (!pendingRequest) {
        return;
      }
      if (result) {
        if (drafts.current.resourceId !== resourceId) clearFormsDraft();
        drafts.current.values[pendingRequest.action] = result;
        pendingRequest.resolve(result);
      } else {
        clearFormsDraft();
        pendingRequest.reject(new Error('user_cancelled_forms'));
      }
      setPendingRequest(null);
    },
    [pendingRequest, resourceId, clearFormsDraft],
  );

  const modal = (
    <ResourceFormsModal
      isOpen={!!pendingRequest}
      resourceId={resourceId}
      action={pendingRequest?.action ?? 'start'}
      forms={pendingRequest?.forms ?? []}
      initialSubmissions={
        pendingRequest && drafts.current.resourceId === resourceId
          ? drafts.current.values[pendingRequest.action]
          : undefined
      }
      onSubmit={(values) => handleClose(values)}
      onCancel={() => handleClose()}
      onSkip={pendingRequest?.canSkip ? handleSkip : undefined}
    />
  );

  return { requestForms, requestEndForms, modal, clearFormsDraft };
}
