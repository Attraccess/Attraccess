import { SessionNotesModal, SessionModalMode } from '../SessionNotesModal/index';
import { InsufficientBalanceModal } from './insufficientBalanceModal/index';
import { SupervisedStartModal } from '../SupervisedStartModal/index';
import { useStartReadiness } from '../../hooks/useStartReadiness';
import { useCallback, useContext, useState } from 'react';
import {
  StartUsageSessionDto,
  useUnlockDoor,
  useUnlatchDoor,
  useLockDoor,
  useOpenDoor,
  ApiError,
  FormSubmissionRequestDto,
  UseResourceUsageGetActiveSessionKeyFn,
  UseResourceUsageGetHistoryKeyFn,
  useGetOneResourceById,
  ResourceType,
  SupervisionMode,
} from '@attraccess/react-query-client';
import { isFormsMissingError, useStartSessionWithConfirmation } from '../../hooks/useStartSessionWithConfirmation';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { LinkStartContext } from '../../hooks/LinkStartContext';
import { useSessionNotes } from '../SessionNotesModal/useSessionNotes';
import { useDeviceFailureText } from '../../deviceFailure/useDeviceFailureText';
import { useSessionDurationEstimate } from '../../hooks/useSessionDurationEstimate';
import { ResourceFormAction } from '../../../../forms/types';
import { useResourceFormsSubmission } from '../../../forms/hooks/useResourceFormsSubmission';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import { useRefreshNetworkRestrictionOnError } from '../../../../../hooks/useRefreshNetworkRestrictionOnError';
import en from './translations/en.json';
import de from './translations/de.json';
import { getTranslationKeyForApiError } from '../../../../../utils/apiError';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';

export interface StartSessionFlowOptions {
  insufficientBalanceDesiredAmount?: number;
  /** As `StartSessionControls`' prop of the same name; SUPERVISION_REQUIRED needs no flag (`needsSupervisor`). */
  requiresSupervision?: boolean;
  /** Runs after a start (or door action) succeeded, besides the cache refresh and the success toast. */
  onStarted?: () => void;
  /**
   * Runs when the server refused a start or door action (not a plugin confirmation), or when the forms of a start could
   * not be loaded, so a list can show what changed.
   */
  onStartFailed?: () => void;
  /** Ask the start readiness every 15 s. The dashboard turns it off: the server checks every start. Default: on. */
  pollReadiness?: boolean;
}

/**
 * The whole start flow of a resource, shared by the resource page and the dashboard: the duration estimate, required
 * forms, notes, supervisor request, plugin confirmation, insufficient-balance notice, the door actions and the toasts.
 * The caller shows the controls and renders `dialogs` once next to them.
 */
export function useStartSessionFlow(resourceId: number, options: Readonly<StartSessionFlowOptions> = {}) {
  const { insufficientBalanceDesiredAmount, requiresSupervision, onStarted, onStartFailed, pollReadiness } = options;

  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });

  // supervision_required forbids a solo start for everyone, introduced or not — the backend rejects
  // it outright. Deciding that here rather than at the call sites means no caller can forget it:
  // the maintenance view renders these controls too, with no knowledge of supervision (ATT-815).
  const needsSupervisor =
    (requiresSupervision ?? false) || resource?.supervisionMode === SupervisionMode.SUPERVISION_REQUIRED;

  const { t, tExists } = useTranslations({
    en: {
      ...en,
      api: API_ERROR_TRANSLATIONS_EN,
    },
    de: {
      ...de,
      api: API_ERROR_TRANSLATIONS_DE,
    },
  });
  const queryClient = useQueryClient();
  const readiness = useStartReadiness(resourceId, { poll: pollReadiness });
  const isNotReady = readiness?.ready === false;
  const toast = useToastMessage();
  const refreshNetworkRestriction = useRefreshNetworkRestrictionOnError();
  const { describeError } = useDeviceFailureText();

  const [isNotesModalOpen, setIsNotesModalOpen] = useState(false);
  const { notes, setNotes, clearNotes } = useSessionNotes(String(resourceId));
  const isLinkStarting = useContext(LinkStartContext);
  const { run, running } = useSingleFlight<'start'>(isLinkStarting);
  const [isInsufficientBalance, setIsInsufficientBalance] = useState(false);
  const [supervisedRequestBody, setSupervisedRequestBody] = useState<StartUsageSessionDto | null>(null);

  const onStartSuccessBase = useCallback(() => {
    setIsNotesModalOpen(false);
    onStarted?.();

    // Invalidate the active session query to refetch data
    queryClient.invalidateQueries({
      queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }),
    });
    // Invalidate all history queries for this resource (regardless of pagination/user filters)
    queryClient.invalidateQueries({
      predicate: (query) => {
        const baseHistoryKey = UseResourceUsageGetHistoryKeyFn({ path: { resourceId } });
        return (
          query.queryKey[0] === baseHistoryKey[0] &&
          query.queryKey.length > 1 &&
          JSON.stringify(query.queryKey[1]).includes(`"resourceId":${resourceId}`)
        );
      },
    });

    if (!resource) {
      return;
    }

    switch (resource.type) {
      case ResourceType.MACHINE:
        toast.success({
          title: t('machine.sessionStarted'),
          description: t('machine.sessionStartedDescription'),
        });
        break;

      case ResourceType.DOOR:
        toast.success({
          title: t('door.success.title'),
          description: t('door.success.description'),
        });
        break;

      default: {
        const exhaustiveCheck: never = resource?.type;
        throw new Error(`Unknown resource type: ${exhaustiveCheck}`);
      }
    }
  }, [resourceId, t, queryClient, toast, resource, onStarted]);

  const onStartError = useCallback(
    (error: ApiError, { isAnsweredByForms = false } = {}) => {
      refreshNetworkRestriction(error);
      onStartFailed?.();
      // The forms the server asks for follow; a failure to load them is reported then.
      if (!resource || isAnsweredByForms) {
        return;
      }

      const { errorMessage } = getTranslationKeyForApiError({
        error,
        t,
        tExists,
        baseTranslationKey: 'api',
      });

      if (errorMessage === 'INSUFFICIENT_BALANCE') {
        setIsInsufficientBalance(true);
      }

      const deviceFailure = describeError(error, resource.type === ResourceType.DOOR ? 'door' : 'start');
      if (deviceFailure) {
        toast.error(deviceFailure);
        return;
      }

      toast.apiError({
        error,
        t,
        tExists,
        baseTranslationKey: 'api',
      });
    },
    [describeError, t, toast, resource, tExists, refreshNetworkRestriction, onStartFailed],
  );

  const {
    requestForms,
    modal: formsModal,
    clearFormsDraft,
  } = useResourceFormsSubmission(resourceId, { onLoadFailed: onStartFailed });
  const { ask: askDuration, dialog: durationDialog } = useSessionDurationEstimate(resourceId);
  const notifyStartSuccess = onStartSuccessBase;
  const onStartSuccess = useCallback(() => {
    clearFormsDraft();
    clearNotes();
    notifyStartSuccess();
  }, [clearFormsDraft, clearNotes, notifyStartSuccess]);
  const startSession = useStartSessionWithConfirmation(resourceId, {
    onSuccess: onStartSuccess,
    // A start with its own error handler retries with the forms the server asks for.
    onError: (error, _body, hasCallError) =>
      onStartError(error, { isAnsweredByForms: hasCallError && isFormsMissingError(error) }),
  });
  const {
    start: startSessionWithConfirmation,
    isPending: startUsageSessionIsPending,
    dialog: confirmationDialog,
  } = startSession;

  const { mutate: unlockDoorMutate, isPending: unlockDoorIsPending } = useUnlockDoor(undefined, {
    onSuccess: onStartSuccess,
    onError: (error) => {
      onStartError(error as ApiError);
    },
  });

  const { mutate: lockDoorMutate, isPending: lockDoorIsPending } = useLockDoor(undefined, {
    onSuccess: onStartSuccess,
    onError: (error) => {
      onStartError(error as ApiError);
    },
  });

  const { mutate: unlatchDoorMutate, isPending: unlatchDoorIsPending } = useUnlatchDoor(undefined, {
    onSuccess: onStartSuccess,
    onError: (error) => {
      onStartError(error as ApiError);
    },
  });

  const { mutate: openDoorMutate, isPending: openDoorIsPending } = useOpenDoor(undefined, {
    onSuccess: onStartSuccess,
    onError: (error) => {
      onStartError(error as ApiError);
    },
  });

  const [selectedProjectId, setSelectedProjectId] = useState<number | undefined>(undefined);

  const gatherFormSubmissions = useCallback(
    async (action: ResourceFormAction): Promise<FormSubmissionRequestDto[] | null> => {
      try {
        return await requestForms(action);
      } catch (error) {
        if ((error as Error).message === 'user_cancelled_forms') {
          return null;
        }
        throw error;
      }
    },
    [requestForms],
  );

  const submitStartSessionWithRetry = useCallback(
    (action: ResourceFormAction, requestBody: StartUsageSessionDto) =>
      startSessionWithConfirmation(requestBody, async (error) => {
        if (!isFormsMissingError(error)) {
          return;
        }

        const retrySubmissions = await gatherFormSubmissions(action);
        if (!retrySubmissions) {
          return;
        }

        await startSessionWithConfirmation({ ...requestBody, formSubmissions: retrySubmissions });
      }),
    [gatherFormSubmissions, startSessionWithConfirmation],
  );

  const handleStartSession = useCallback(
    (opts?: StartUsageSessionDto) =>
      run('start', async () => {
        const action: ResourceFormAction = opts?.forceTakeOver ? 'takeover' : 'start';
        // The estimate comes first and stays in the request body, so every retry (forms, plugin confirmation) sends it.
        const estimate = await askDuration();
        if (estimate === null) {
          return;
        }
        const formSubmissions = await gatherFormSubmissions(action);
        if (formSubmissions === null) {
          return;
        }

        const requestBody: StartUsageSessionDto = {
          ...(opts ?? {}),
          projectId: selectedProjectId,
          formSubmissions,
          ...(estimate === undefined ? {} : { estimatedDurationMinutes: estimate }),
        };

        // Not introduced but supervision is allowed: defer to supervisor approval
        // instead of starting directly. The user-facing start flow is unchanged.
        if (needsSupervisor) {
          setIsNotesModalOpen(false);
          setSupervisedRequestBody(requestBody);
          return;
        }

        await submitStartSessionWithRetry(action, requestBody);
      }),
    [run, askDuration, gatherFormSubmissions, needsSupervisor, selectedProjectId, submitStartSessionWithRetry],
  );

  const handleOpenStartSessionModal = () => {
    setIsNotesModalOpen(true);
  };

  const handleLockDoor = useCallback(
    () => lockDoorMutate({ path: { resourceId: resourceId } }),
    [lockDoorMutate, resourceId],
  );
  const handleUnlockDoor = useCallback(
    () => unlockDoorMutate({ path: { resourceId: resourceId } }),
    [resourceId, unlockDoorMutate],
  );
  const handleUnlatchDoor = useCallback(
    () => unlatchDoorMutate({ path: { resourceId: resourceId } }),
    [resourceId, unlatchDoorMutate],
  );
  const handleOpenDoor = useCallback(
    () => openDoorMutate({ path: { resourceId: resourceId } }),
    [openDoorMutate, resourceId],
  );

  // From the press on: what the start asks first has to load too.
  const isStarting = isLinkStarting || running !== null || startUsageSessionIsPending;

  const dialogs = (
    <>
      <SessionNotesModal
        isOpen={isNotesModalOpen}
        onClose={() => setIsNotesModalOpen(false)}
        onConfirm={(notes) => void handleStartSession({ notes, forceTakeOver: false })}
        mode={SessionModalMode.START}
        isSubmitting={isStarting}
        notes={notes}
        onNotesChange={setNotes}
      />

      <InsufficientBalanceModal
        isOpen={isInsufficientBalance}
        onClose={() => setIsInsufficientBalance(false)}
        desiredAmount={insufficientBalanceDesiredAmount}
      />

      {supervisedRequestBody && (
        <SupervisedStartModal
          isOpen={true}
          onClose={() => setSupervisedRequestBody(null)}
          resourceId={resourceId}
          requestBody={supervisedRequestBody}
          onApproved={() => {
            setSupervisedRequestBody(null);
            onStartSuccess();
          }}
        />
      )}
      {formsModal}
      {durationDialog}
      {confirmationDialog}
    </>
  );

  return {
    resource,
    readiness,
    isNotReady,
    needsSupervisor,
    selectedProjectId,
    setSelectedProjectId,
    /** Starts right away (after the estimate and forms, where the resource asks for them). */
    start: () => void handleStartSession(),
    startWithNotes: handleOpenStartSessionModal,
    isStarting,
    door: {
      lock: handleLockDoor,
      unlock: handleUnlockDoor,
      unlatch: handleUnlatchDoor,
      open: handleOpenDoor,
      lockIsPending: lockDoorIsPending,
      unlockIsPending: unlockDoorIsPending,
      unlatchIsPending: unlatchDoorIsPending,
      openIsPending: openDoorIsPending,
    },
    dialogs,
  };
}
