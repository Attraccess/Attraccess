import { useCallback, useRef, useState } from 'react';
import {
  FormResponseDto,
  FormSubmissionRequestDto,
  resourceFormsGetRequirements,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../components/toastProvider';
import { ResourceFormAction } from '../../../forms/types';
import { ResourceFormsModal } from '../components/ResourceFormsModal';
import en from '../translations/en.json';
import de from '../translations/de.json';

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

/**
 * A failed load of the forms of these actions is reported here, and the caller stops as for a cancel. The project
 * change reports its own.
 */
const SESSION_ACTIONS = ['start', 'takeover', 'end'] as const;

interface Options {
  /** The forms of a session action could not be loaded. */
  onLoadFailed?: () => void;
}

export function useResourceFormsSubmission(resourceId: number, { onLoadFailed }: Readonly<Options> = {}) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const [pendingRequest, setPendingRequest] = useState<PendingRequest | null>(null);
  const rejectShownRequest = useRef<((reason: Error) => void) | null>(null);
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

  /** Says that a session action did not happen because what it has to ask could not be loaded. */
  const reportLoadFailed = useCallback(
    (action: (typeof SESSION_ACTIONS)[number]) =>
      toast.error({
        title: t(`loadFailed.${action}.title`),
        description: t(`loadFailed.${action}.description`),
      }),
    [t, toast],
  );

  const askForForms = useCallback(
    async (action: ResourceFormAction, canSkip: boolean): Promise<FormSubmissionRequestDto[] | null> => {
      let forms: FormResponseDto[] | undefined;
      try {
        ({ data: forms } = await resourceFormsGetRequirements({
          path: { resourceId },
          query: { action },
          throwOnError: true,
        }));
      } catch (error) {
        const sessionAction = SESSION_ACTIONS.find((candidate) => candidate === action);
        if (!sessionAction) throw error;
        reportLoadFailed(sessionAction);
        onLoadFailed?.();
        throw new Error('user_cancelled_forms', { cause: error });
      }
      if (!forms?.length) {
        return [];
      }

      return new Promise<FormSubmissionRequestDto[] | null>((resolve, reject) => {
        // Only one request can be shown: whoever waits for a replaced one must not wait forever.
        rejectShownRequest.current?.(new Error('user_cancelled_forms'));
        rejectShownRequest.current = reject;
        setPendingRequest({ action, forms, canSkip, resolve, reject });
      });
    },
    [resourceId, reportLoadFailed, onLoadFailed],
  );

  const requestForms = useCallback(
    async (action: ResourceFormAction): Promise<FormSubmissionRequestDto[]> => (await askForForms(action, false)) ?? [],
    [askForForms],
  );

  /**
   * The end forms, which whoever may end another person's session can skip (`canSkip`). Resolves with what the end
   * call sends, or null when the user cancelled the end or the forms could not be loaded.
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

  return { requestForms, requestEndForms, modal, clearFormsDraft, reportLoadFailed };
}
