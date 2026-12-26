import { ButtonGroup, Dropdown, DropdownTrigger, DropdownMenu, DropdownItem, DropdownPopover } from '@heroui/react';
import { SessionStatusCard } from '../SessionStatusCard/index';
import { buttonVariants } from '@heroui/styles';
import { UserX, ChevronDownIcon, MessageCircle } from 'lucide-react';
import {
  AttraccessUser,
  Button,
  ConfirmableButton,
  DateTimeDisplay,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { SessionNotesModal, SessionModalMode } from '../SessionNotesModal/index';
import { useState, useCallback, useContext, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useResourceUsageGetActiveSession,
  useResourceUsageCanControl,
  useGetOneResourceById,
  useResourceIntroducersIsIntroducer,
  useMessagingContactResourceHolder,
  FormSubmissionRequestDto,
  UseResourceUsageGetActiveSessionKeyFn,
  UseResourceUsageGetHistoryKeyFn,
} from '@attraccess/react-query-client';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { useNetworkRestriction } from '../../../../../hooks/useNetworkRestriction';
import { NetworkRestrictedHint } from '../../../../../components/networkRestriction/NetworkRestrictedHint';
import { useAuth } from '../../../../../hooks/useAuth';
import { useToastMessage } from '../../../../../components/toastProvider';
import en from './translations/en.json';
import de from './translations/de.json';
import { useResourceFormsSubmission } from '../../../forms/hooks/useResourceFormsSubmission';
import { SessionAutoEnd } from '../SessionAutoEnd';
import { useCanEndOtherSessions } from '../../hooks/useCanEndOtherSessions';
import { useQueryClient } from '@tanstack/react-query';
import { useStartSessionWithConfirmation } from '../../hooks/useStartSessionWithConfirmation';
import { useSessionDurationEstimate } from '../../hooks/useSessionDurationEstimate';
import { sessionStartOf } from '../../sessionDuration';
import { useStartReadiness } from '../../hooks/useStartReadiness';
import { useDeviceFailureText } from '../../deviceFailure/useDeviceFailureText';
import { useEndSession } from '../../endSession/useEndSession';
import { useSessionFlow } from '../../hooks/useSessionFlow';
import { LinkStartContext } from '../../hooks/LinkStartContext';
import { useSessionNotes } from '../SessionNotesModal/useSessionNotes';

export function useInvalidateSessionHistory(resourceId: number) {
  const queryClient = useQueryClient();
  return () => {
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
  };
}

export interface OtherUserSessionDisplayProps {
  resourceId: number;
}

export function OtherUserSessionDisplay({ resourceId }: OtherUserSessionDisplayProps) {
  const { t } = useTranslations({ en, de });
  const { hasPermission, user } = useAuth();
  const { isRestricted } = useNetworkRestriction();
  // A takeover is a start, so a resource that cannot start sessions cannot be taken over either.
  const readiness = useStartReadiness(resourceId);
  const takeoverRestricted = isRestricted(NetworkRestrictedAction.UsageTakeover) || readiness?.ready === false;
  const endRestricted = isRestricted(NetworkRestrictedAction.UsageEnd);
  const { success, error: showError } = useToastMessage();
  const invalidateSessionHistory = useInvalidateSessionHistory(resourceId);
  const navigate = useNavigate();
  // The session whose notes dialog is open: when somebody else takes over, a dialog about the former session closes.
  const [takeoverNotesFor, setTakeoverNotesFor] = useState<string | null>(null);
  const [stopNotesFor, setStopNotesFor] = useState<string | null>(null);
  const { describeError } = useDeviceFailureText();
  const { requestForms, requestEndForms, modal: formsModal, clearFormsDraft } = useResourceFormsSubmission(resourceId);

  const { data: activeSessionResponse } = useResourceUsageGetActiveSession({ path: { resourceId } });
  const activeSession = useMemo(() => activeSessionResponse?.usage, [activeSessionResponse]);

  // What is typed about one person's session must not show up for the next person's.
  const sessionKey = activeSession ? `${resourceId}:${activeSession.userId}:${sessionStartOf(activeSession)}` : '';
  const shownSessionKey = useRef(sessionKey);
  shownSessionKey.current = sessionKey;
  const takeoverNotes = useSessionNotes(sessionKey);
  const stopNotes = useSessionNotes(sessionKey);
  const isLinkStarting = useContext(LinkStartContext);
  const { run, running, isBusy } = useSessionFlow<'takeover' | 'stop'>(isLinkStarting);

  const { data: access } = useResourceUsageCanControl({ path: { resourceId } });

  const { data: permissions } = useResourceIntroducersIsIntroducer(
    { path: { resourceId, userId: user?.id as number }, query: { includeGroups: true } },
    undefined,
    {
      enabled: !!user?.id,
    },
  );

  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { canEndSession } = useCanEndOtherSessions(resourceId);

  const canUpdateResources = hasPermission('resources.update');
  const canStartSession = canUpdateResources || access?.canControl || permissions?.isIntroducer;
  const canTakeover = resource?.allowTakeOver && canStartSession;
  const canStopOtherUserSession = canEndSession(activeSession);

  // A takeover is a start for the new user, so it gets the plugin confirmation and block handling too.
  const startSession = useStartSessionWithConfirmation(resourceId, {
    onSuccess: () => {
      clearFormsDraft();
      takeoverNotes.clearNotes();
      setTakeoverNotesFor(null);

      invalidateSessionHistory();
      success({
        title: t('takeover.successful'),
        description: t('takeover.successfulDescription'),
      });
    },
    onError: (err) => {
      showError(
        describeError(err, 'start') ?? { title: t('takeover.error'), description: t('takeover.errorDescription') },
      );
      console.error('Failed to takeover session:', err);
      // The shown session may be over, e.g. without a live event: reload, so the matching control is offered.
      invalidateSessionHistory();
    },
    // The plugin confirmation or block notice replaces the notes modal.
    onPluginNotice: () => setTakeoverNotesFor(null),
  });

  const { start: startTakeover } = startSession;
  const { ask: askDuration, dialog: durationDialog } = useSessionDurationEstimate(resourceId);

  // After a refusal, e.g. NETWORK_RESTRICTED when the user's network changed since the controls were drawn, the notes
  // modal stays open with what was typed, and the refreshed status disables the control.
  const stopSession = useEndSession({
    onDeviceFailure: () => setStopNotesFor(null),
    onEnded: () => {
      clearFormsDraft();
      stopNotes.clearNotes();
      setStopNotesFor(null);
      invalidateSessionHistory();
    },
    onSuccess: () => {
      success({
        title: t('stopOtherUserSession.successful'),
        description: t('stopOtherUserSession.successfulDescription'),
      });
    },
  });
  const { endAsync } = stopSession;

  const isTakingOver = isLinkStarting || running === 'takeover' || startSession.isPending;
  const isStopping = running === 'stop' || stopSession.isPending;
  const isAnyRunning = isBusy || isTakingOver || isStopping;

  const contactHolder = useMessagingContactResourceHolder(undefined, {
    onSuccess: ({ conversationId }) => {
      navigate(`/messages?conversation=${conversationId}&resourceRef=${resourceId}`);
    },
    onError: () => {
      showError({ title: t('contact.error'), description: t('contact.errorDescription') });
    },
  });

  const handleContactHolder = useCallback(() => {
    // Name the shown holder, so the message never goes to someone who started after the shown session ended.
    contactHolder.mutate({ path: { resourceId }, query: { userId: activeSession?.userId } });
  }, [activeSession?.userId, contactHolder, resourceId]);

  const runTakeover = useCallback(
    (body: { notes?: string }) =>
      run('takeover', async () => {
        // The new holder states how long they will use the machine, as for a start.
        const estimate = await askDuration();
        if (estimate === null) return;
        let formSubmissions: FormSubmissionRequestDto[];
        try {
          formSubmissions = await requestForms('takeover');
        } catch (error) {
          if ((error as Error).message === 'user_cancelled_forms') {
            return;
          }
          throw error;
        }
        // Somebody else took over while the user answered: they agreed to end the former session, not this one.
        if (shownSessionKey.current && shownSessionKey.current !== sessionKey) {
          showError({ title: t('takeover.error'), description: t('takeover.errorDescription') });
          return;
        }

        await startTakeover({
          ...body,
          forceTakeOver: true,
          formSubmissions,
          ...(estimate === undefined ? {} : { estimatedDurationMinutes: estimate }),
        });
      }),
    [run, askDuration, requestForms, startTakeover, sessionKey, showError, t],
  );

  const runStopOtherSession = useCallback(
    (body: { notes?: string }) =>
      run('stop', async () => {
        // Target the shown session by id: if it ended meanwhile, the server refuses instead of stopping whoever
        // started next.
        const usageId = activeSession?.id;
        if (usageId === undefined) return;
        const forms = await requestEndForms({ canSkip: true });
        if (!forms) return;
        // A refusal is reported by the end hook.
        await endAsync({ resourceId, body: { ...body, ...forms, usageId } }).catch(() => undefined);
      }),
    [run, activeSession?.id, endAsync, requestEndForms, resourceId],
  );

  const handleStopOtherUserSessionWithNotes = async (notes: string) => {
    await runStopOtherSession({ notes });
  };

  const handleTakeoverWithNotes = async (notes: string) => {
    await runTakeover({ notes });
  };

  const handleImmediateTakeover = useCallback(() => {
    void runTakeover({});
  }, [runTakeover]);

  const handleOpenTakeoverModal = () => {
    setTakeoverNotesFor(sessionKey);
  };

  const handleOpenStopOtherUserSessionModal = () => {
    setStopNotesFor(sessionKey);
  };

  const handleImmediateStopOtherUserSession = useCallback(() => {
    void runStopOtherSession({});
  }, [runStopOtherSession]);

  // Early return if no active session or it belongs to current user
  if (!activeSession || activeSession.userId === user?.id) {
    return null;
  }

  const holderName = activeSession.user ? formatUserDisplayName(activeSession.user) : undefined;

  return (
    <>
      <SessionStatusCard
        accent="warning"
        statusLabel={t('inUse')}
        centerStatus
        bodyClassName="text-center"
        data-cy="other-user-session-card"
        chipDataCy="other-user-in-use-chip"
        repeatsPageStatus
      >
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('resourceInUseBy')}</p>
        <div className="flex justify-center">
          {activeSession.user ? (
            <AttraccessUser user={activeSession.user} />
          ) : (
            <p className="text-sm font-medium text-gray-900 dark:text-white">{t('unknownUser')}</p>
          )}
        </div>

        <p className="text-xs text-gray-400 dark:text-gray-500">
          ({t('sessionStarted')} <DateTimeDisplay date={sessionStartOf(activeSession)} />)
        </p>

        {activeSession.autoEndAt && (
          <SessionAutoEnd
            resourceId={resourceId}
            usage={activeSession}
            canExtend={canEndSession(activeSession)}
            centered
          />
        )}

        {activeSession.supervisorUser && (
          <div className="space-y-1 flex flex-col items-center">
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('supervisedBy')}:</p>
            <AttraccessUser user={activeSession.supervisorUser} />
          </div>
        )}

        {/* A redacted session has no user: the viewer may not know who holds the resource, so they cannot contact them. */}
        {activeSession.user && (
          <div>
            <Button
              variant="ghost"
              size="sm"
              isPending={contactHolder.isPending}
              onPress={handleContactHolder}
              data-cy="contact-current-user-button"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              {t('contact.button')}
            </Button>
          </div>
        )}

        {canTakeover && (
          <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{t('takeover.available')}</p>
            <ButtonGroup className="w-full">
              <Button
                variant="danger-soft"
                isPending={isTakingOver}
                isDisabled={takeoverRestricted || isStopping}
                onPress={handleImmediateTakeover}
              >
                <UserX className="w-4 h-4" />
                {t('takeover.button')}
              </Button>
              <Dropdown>
                <DropdownTrigger
                  isDisabled={takeoverRestricted || isAnyRunning}
                  aria-label={t('takeover.optionsMenu.label')}
                  className={`${buttonVariants({ isIconOnly: true, variant: 'danger-soft' })} inline-flex items-center justify-center`}
                >
                  <ChevronDownIcon />
                </DropdownTrigger>
                <DropdownPopover>
                  <DropdownMenu aria-label={t('takeover.optionsMenu.label')}>
                    <DropdownItem key="takeoverWithNotes" id="takeoverWithNotes" onAction={handleOpenTakeoverModal}>
                      {t('takeover.optionsMenu.takeoverWithNotes.label')}
                    </DropdownItem>
                  </DropdownMenu>
                </DropdownPopover>
              </Dropdown>
            </ButtonGroup>
            <NetworkRestrictedHint actions={NetworkRestrictedAction.UsageTakeover} className="mt-2" />
          </div>
        )}

        {canStopOtherUserSession && (
          <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{t('stopOtherUserSession.available')}</p>
            <ButtonGroup className="w-full">
              {/* Ending someone else's session cannot be undone, so it asks first. The notes option asks in its modal. */}
              <ConfirmableButton
                // A confirmation about one person's session must not turn into one about the next person's.
                key={sessionKey}
                label={
                  holderName
                    ? t('stopOtherUserSession.button', { name: holderName })
                    : t('stopOtherUserSession.buttonUnknownUser')
                }
                icon={<UserX className="w-4 h-4" />}
                status="error"
                isPending={isStopping}
                isDisabled={endRestricted || isTakingOver}
                data-cy="stop-other-user-session-button"
                confirm={{
                  title: holderName
                    ? t('stopOtherUserSession.confirm.title', { name: holderName })
                    : t('stopOtherUserSession.confirm.titleUnknownUser'),
                  message: t('stopOtherUserSession.confirm.message'),
                  confirmLabel: t('stopOtherUserSession.confirm.confirm'),
                  cancelLabel: t('stopOtherUserSession.confirm.cancel'),
                  'data-cy': 'stop-other-user-session-dialog',
                  confirmDataCy: 'stop-other-user-session-confirm',
                }}
                onConfirm={handleImmediateStopOtherUserSession}
              />
              <Dropdown>
                <DropdownTrigger
                  isDisabled={endRestricted || isAnyRunning}
                  aria-label={t('stopOtherUserSession.optionsMenu.label')}
                  className={`${buttonVariants({ isIconOnly: true, variant: 'danger' })} inline-flex items-center justify-center`}
                >
                  <ChevronDownIcon />
                </DropdownTrigger>
                <DropdownPopover>
                  <DropdownMenu aria-label={t('stopOtherUserSession.optionsMenu.label')}>
                    <DropdownItem
                      key="stopOtherUserSessionWithNotes"
                      id="stopOtherUserSessionWithNotes"
                      onAction={handleOpenStopOtherUserSessionModal}
                    >
                      {t('stopOtherUserSession.optionsMenu.stopOtherUserSessionWithNotes.label')}
                    </DropdownItem>
                  </DropdownMenu>
                </DropdownPopover>
              </Dropdown>
            </ButtonGroup>
            <NetworkRestrictedHint actions={NetworkRestrictedAction.UsageEnd} className="mt-2" />
          </div>
        )}
      </SessionStatusCard>

      <SessionNotesModal
        isOpen={takeoverNotesFor === sessionKey}
        onClose={() => setTakeoverNotesFor(null)}
        onConfirm={(notes) => void handleTakeoverWithNotes(notes)}
        mode={SessionModalMode.START}
        isSubmitting={isAnyRunning}
        notes={takeoverNotes.notes}
        onNotesChange={takeoverNotes.setNotes}
        title={t('takeover.notesDialog.title')}
        description={
          holderName
            ? t('takeover.notesDialog.description', { name: holderName })
            : t('takeover.notesDialog.descriptionUnknownUser')
        }
      />

      <SessionNotesModal
        isOpen={stopNotesFor === sessionKey}
        onClose={() => setStopNotesFor(null)}
        onConfirm={(notes) => void handleStopOtherUserSessionWithNotes(notes)}
        mode={SessionModalMode.END}
        isSubmitting={isAnyRunning}
        notes={stopNotes.notes}
        onNotesChange={stopNotes.setNotes}
      />
      {formsModal}
      {stopSession.dialog}
      {startSession.dialog}
      {durationDialog}
    </>
  );
}
