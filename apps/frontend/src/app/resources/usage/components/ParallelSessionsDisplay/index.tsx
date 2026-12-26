import { useCallback, useRef, useState } from 'react';
import { formatUserDisplayName } from '@attraccess/shared';
import { useNavigate } from 'react-router-dom';
import { MessageCircle, UserX } from 'lucide-react';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { useNetworkRestriction } from '../../../../../hooks/useNetworkRestriction';
import { NetworkRestrictedHint } from '../../../../../components/networkRestriction/NetworkRestrictedHint';
import { AttraccessUser, Button, DateTimeDisplay, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceUsage, useMessagingContactResourceHolder } from '@attraccess/react-query-client';
import { SessionStatusCard } from '../SessionStatusCard';
import { SessionNotesModal, SessionModalMode } from '../SessionNotesModal';
import { useInvalidateSessionHistory } from '../OtherUserSessionDisplay';
import { useResourceFormsSubmission } from '../../../forms/hooks/useResourceFormsSubmission';
import { useToastMessage } from '../../../../../components/toastProvider';
import { SessionAutoEnd } from '../SessionAutoEnd';
import { useMaintenanceCheck } from '../../hooks/useMaintenanceCheck';
import { useCanEndOtherSessions } from '../../hooks/useCanEndOtherSessions';
import { useEndSession } from '../../endSession/useEndSession';
import { useAuth } from '../../../../../hooks/useAuth';
import en from './translations/en.json';
import de from './translations/de.json';
import { sessionStartOf } from '../../sessionDuration';
import { useSessionFlow } from '../../hooks/useSessionFlow';
import { useSessionNotes } from '../SessionNotesModal/useSessionNotes';

export interface ParallelSessionsDisplayProps {
  resourceId: number;
  /** Active sessions of everybody except the current user. */
  usages: ResourceUsage[];
  activeSessionCount: number;
  maxParallelSessions: number;
}

/** Other people's sessions on a machine that allows several parallel sessions. */
export function ParallelSessionsDisplay({
  resourceId,
  usages,
  activeSessionCount,
  maxParallelSessions,
}: ParallelSessionsDisplayProps) {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isRestricted } = useNetworkRestriction();
  const endRestricted = isRestricted(NetworkRestrictedAction.UsageEnd);
  const { success, error: showError } = useToastMessage();
  const invalidateSessionHistory = useInvalidateSessionHistory(resourceId);
  const { requestEndForms, modal: formsModal, clearFormsDraft } = useResourceFormsSubmission(resourceId);
  const [usageToEnd, setUsageToEnd] = useState<ResourceUsage | null>(null);
  const notesKey = usageToEnd ? `${usageToEnd.userId ?? usageToEnd.id}:${sessionStartOf(usageToEnd)}` : '';
  const { notes, setNotes, clearNotes } = useSessionNotes(notesKey);
  const { run, isBusy } = useSessionFlow<'end'>();
  // The dialog may be closed when the end succeeds: a device failure replaces it with its own dialog, which retries.
  const endingKey = useRef('');
  const [contactingUserId, setContactingUserId] = useState<number | null>(null);
  const { canEndSession } = useCanEndOtherSessions(resourceId);
  const {
    requestMaintenanceCheck,
    showMaintenanceRequestResult,
    modal: maintenanceCheckModal,
  } = useMaintenanceCheck(resourceId);

  const endSession = useEndSession({
    onDeviceFailure: () => setUsageToEnd(null),
    onEnded: (ended) => {
      clearFormsDraft();
      clearNotes(endingKey.current);
      setUsageToEnd(null);
      invalidateSessionHistory();
      showMaintenanceRequestResult(ended?.maintenanceRequestFiled);
    },
    onSuccess: () => success({ title: t('endSession.successful'), description: t('endSession.successfulDescription') }),
  });
  const { endAsync } = endSession;

  const contactHolder = useMessagingContactResourceHolder(undefined, {
    onSuccess: ({ conversationId }) => {
      navigate(`/messages?conversation=${conversationId}&resourceRef=${resourceId}`);
    },
    onError: () => {
      showError({ title: t('contact.error'), description: t('contact.errorDescription') });
    },
    onSettled: () => setContactingUserId(null),
  });

  const confirmEnd = useCallback(
    (notes: string) =>
      run('end', async () => {
        if (!usageToEnd) return;
        endingKey.current = notesKey;
        // Only asked when the session is the viewer's own.
        const checkAnswer = await requestMaintenanceCheck(usageToEnd.userId);
        if (!checkAnswer) return;
        const forms = await requestEndForms({ canSkip: usageToEnd.userId !== user?.id });
        if (!forms) return;
        // A refusal is reported by the end hook.
        await endAsync({ resourceId, body: { ...checkAnswer, ...forms, usageId: usageToEnd.id, notes } }).catch(
          () => undefined,
        );
      }),
    [run, endAsync, requestEndForms, requestMaintenanceCheck, resourceId, usageToEnd, notesKey, user?.id],
  );

  const isFull = activeSessionCount >= maxParallelSessions;
  const counts = { count: activeSessionCount, max: maxParallelSessions };

  return (
    <>
      <SessionStatusCard
        accent={isFull ? 'danger' : 'warning'}
        statusLabel={isFull ? t('full', counts) : t('inUse', counts)}
        data-cy="parallel-sessions-card"
        chipDataCy="parallel-sessions-chip"
      >
        {usages.length > 0 && (
          <>
            <p className="text-sm text-muted">{t('otherSessions')}</p>
            <ul className="space-y-3">
              {usages.map((usage) => {
                const canEnd = canEndSession(usage);
                const name = usage.user ? formatUserDisplayName(usage.user) : t('unknownUser');
                return (
                  <li
                    key={usage.id}
                    className="flex flex-wrap items-center justify-between gap-2"
                    data-cy={`parallel-session-${usage.id}`}
                  >
                    <div className="min-w-0 space-y-1">
                      {usage.user ? (
                        <AttraccessUser user={usage.user} />
                      ) : (
                        <p className="text-sm font-medium">{t('unknownUser')}</p>
                      )}
                      <p className="text-xs text-muted">
                        {t('sessionStarted')} <DateTimeDisplay date={sessionStartOf(usage)} />
                      </p>
                      {usage.autoEndAt && <SessionAutoEnd resourceId={resourceId} usage={usage} canExtend={canEnd} />}
                      {usage.supervisorUser && (
                        <div className="flex items-center gap-1 text-xs text-muted">
                          {t('supervisedBy')} <AttraccessUser user={usage.supervisorUser} />
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      {usage.userId !== undefined && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('contact.ariaLabel', { name })}
                          isPending={contactHolder.isPending && contactingUserId === usage.userId}
                          isDisabled={contactHolder.isPending}
                          onPress={() => {
                            setContactingUserId(usage.userId ?? null);
                            contactHolder.mutate({ path: { resourceId }, query: { userId: usage.userId } });
                          }}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          {t('contact.button')}
                        </Button>
                      )}
                      {canEnd && (
                        <Button
                          variant="danger-soft"
                          size="sm"
                          aria-label={t('endSession.ariaLabel', { name })}
                          isDisabled={endRestricted}
                          onPress={() => setUsageToEnd(usage)}
                        >
                          <UserX className="w-3.5 h-3.5" />
                          {t('endSession.button')}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {usages.some(canEndSession) && <NetworkRestrictedHint actions={NetworkRestrictedAction.UsageEnd} />}
          </>
        )}
      </SessionStatusCard>

      <SessionNotesModal
        isOpen={usageToEnd !== null}
        onClose={() => setUsageToEnd(null)}
        onConfirm={(notes) => void confirmEnd(notes)}
        mode={SessionModalMode.END}
        isSubmitting={isBusy || endSession.isPending}
        notes={notes}
        onNotesChange={setNotes}
        description={
          usageToEnd
            ? t('endSession.confirm', {
                name: usageToEnd.user ? formatUserDisplayName(usageToEnd.user) : t('unknownUser'),
              })
            : undefined
        }
      />
      {maintenanceCheckModal}
      {formsModal}
      {endSession.dialog}
    </>
  );
}
