import { recordUsefulAction } from '../../../../../components/DonationPrompt/usefulAction';
import { useState, useCallback, useRef } from 'react';
import { ButtonGroup, Dropdown, DropdownTrigger, DropdownMenu, DropdownItem, DropdownPopover } from '@heroui/react';
import { SessionStatusCard } from '../SessionStatusCard';
import { buttonVariants } from '@heroui/styles';
import { StopCircle, ChevronDownIcon } from 'lucide-react';
import { AttraccessUser, Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { SessionTimer } from '../SessionTimer';
import { SessionAutoEnd } from '../SessionAutoEnd';
import { SessionNotesModal, SessionModalMode } from '../SessionNotesModal';
import {
  useResourceUsageGetActiveSession,
  UseResourceUsageGetActiveSessionKeyFn,
  UseResourceUsageGetHistoryKeyFn,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { useNetworkRestriction } from '../../../../../hooks/useNetworkRestriction';
import { NetworkRestrictedHint } from '../../../../../components/networkRestriction/NetworkRestrictedHint';
import en from './translations/en.json';
import de from './translations/de.json';
import { FlowButtons } from './flowButtons';
import { SessionProjectSection } from './SessionProjectSection';
import { useResourceFormsSubmission } from '../../../forms/hooks/useResourceFormsSubmission';
import { useMaintenanceCheck } from '../../hooks/useMaintenanceCheck';
import { useEndSession } from '../../endSession/useEndSession';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { useSessionNotes } from '../SessionNotesModal/useSessionNotes';
import { PluginSlot } from '../../../../plugins/PluginSlot';
import { RESOURCE_ACTIVE_SESSION_SLOT, ResourceActiveSessionSlotContext } from '@attraccess/plugins-frontend-sdk';

interface ActiveSessionDisplayProps {
  resourceId: number;
  usageId: number;
  startTime: string;
}

export function ActiveSessionDisplay({ resourceId, usageId, startTime }: ActiveSessionDisplayProps) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const { isRestricted } = useNetworkRestriction();
  const endRestricted = isRestricted(NetworkRestrictedAction.UsageEnd);
  const queryClient = useQueryClient();
  const [isNotesModalOpen, setIsNotesModalOpen] = useState(false);
  // By start time: a project split continues this session in a new record.
  const { notes, setNotes, clearNotes } = useSessionNotes(`${resourceId}:${startTime}`);
  const { run, running } = useSingleFlight<'end'>();

  const { requestEndForms, modal: formsModal, clearFormsDraft } = useResourceFormsSubmission(resourceId);
  const {
    requestMaintenanceCheck,
    isWaitingForMaintenanceCheck,
    showMaintenanceRequestResult,
    modal: maintenanceCheckModal,
  } = useMaintenanceCheck(resourceId);

  const endSession = useEndSession({
    onDeviceFailure: () => setIsNotesModalOpen(false),
    onEnded: (ended) => {
      clearFormsDraft();
      clearNotes();
      recordUsefulAction();
      setIsNotesModalOpen(false);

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
      // Reset active session query instead of just invalidating
      queryClient.resetQueries({
        queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }),
      });
      showMaintenanceRequestResult(ended?.maintenanceRequestFiled);
    },
    onSuccess: () => {
      toast.success({
        title: t('sessionEnded.success.title'),
        description: t('sessionEnded.success.description'),
      });
    },
  });
  const { endAsync } = endSession;

  const { data: activeSessionResponse } = useResourceUsageGetActiveSession({ path: { resourceId } });
  // my own session by id: with parallel sessions `usage` may not be the one shown here
  const myUsage =
    activeSessionResponse?.usages?.find((usage) => usage.id === usageId) ??
    (activeSessionResponse?.usage?.id === usageId ? activeSessionResponse.usage : undefined);

  // The record the session runs as now: a project split made elsewhere continues it in a new one, also while the
  // check or the forms of an end are open. Every record of one session has the same start time; a new session does not.
  const runningRef = useRef({ usageId, startTime });
  runningRef.current = { usageId, startTime };

  const runEndSession = useCallback(
    (body: { notes?: string }) =>
      run('end', async () => {
        const checkAnswer = await requestMaintenanceCheck(myUsage?.userId);
        if (!checkAnswer) return;

        const forms = await requestEndForms();
        if (!forms) return;

        const current = runningRef.current;
        // A refusal is reported by the end hook.
        await endAsync({
          resourceId,
          body: {
            ...body,
            ...checkAnswer,
            ...forms,
            usageId: current.startTime === startTime ? current.usageId : usageId,
          },
        }).catch(() => undefined);
      }),
    [run, endAsync, myUsage?.userId, requestEndForms, requestMaintenanceCheck, resourceId, startTime, usageId],
  );

  const immediatelyEndSession = useCallback(() => {
    void runEndSession({});
  }, [runEndSession]);

  const handleEndSession = async (notes: string) => {
    await runEndSession({ notes });
  };

  const isEnding = running !== null || endSession.isPending || isWaitingForMaintenanceCheck;

  const handleOpenEndSessionModal = () => {
    setIsNotesModalOpen(true);
  };

  return (
    <>
      <SessionStatusCard
        accent="success"
        statusLabel={t('live')}
        pulse
        data-cy="active-session-card"
        chipDataCy="active-session-live-chip"
        repeatsPageStatus
      >
        <SessionTimer startTime={startTime} variant="hero" />
        {myUsage?.autoEndAt && <SessionAutoEnd resourceId={resourceId} usage={myUsage} canExtend centered />}

        {myUsage?.supervisorUser && (
          <div className="min-w-0 border-t border-divider pt-4">
            <p className="text-xs uppercase tracking-wide text-default-500 mb-1">{t('supervisedBy')}</p>
            <AttraccessUser user={myUsage.supervisorUser} />
          </div>
        )}

        <FlowButtons resourceId={resourceId} />
        <PluginSlot<ResourceActiveSessionSlotContext>
          slotId={RESOURCE_ACTIVE_SESSION_SLOT}
          context={{ resourceId, usageId }}
        />

        <ButtonGroup className="w-full">
          <Button variant="danger" isPending={isEnding} isDisabled={endRestricted} onPress={immediatelyEndSession}>
            <StopCircle className="w-4 h-4" />
            {t('endSession')}
          </Button>
          <Dropdown>
            <DropdownTrigger
              isDisabled={endRestricted}
              aria-label={t('alternativeEndSessionOptionsMenu.label')}
              className={`${buttonVariants({ isIconOnly: true, variant: 'danger' })} inline-flex items-center justify-center`}
            >
              <ChevronDownIcon />
            </DropdownTrigger>
            <DropdownPopover>
              <DropdownMenu aria-label={t('alternativeEndSessionOptionsMenu.label')}>
                <DropdownItem key="endWithNotes" id="endWithNotes" onAction={handleOpenEndSessionModal}>
                  {t('alternativeEndSessionOptionsMenu.endWithNotes.label')}
                </DropdownItem>
              </DropdownMenu>
            </DropdownPopover>
          </Dropdown>
        </ButtonGroup>
        <NetworkRestrictedHint actions={NetworkRestrictedAction.UsageEnd} />

        {/* Below the buttons: in the fixed-height dashboard tile End Session must show without scrolling. */}
        {myUsage && <SessionProjectSection resourceId={resourceId} usage={myUsage} />}
      </SessionStatusCard>

      <SessionNotesModal
        isOpen={isNotesModalOpen}
        onClose={() => setIsNotesModalOpen(false)}
        onConfirm={(notes) => void handleEndSession(notes)}
        mode={SessionModalMode.END}
        isSubmitting={isEnding}
        notes={notes}
        onNotesChange={setNotes}
      />
      {maintenanceCheckModal}
      {formsModal}
      {endSession.dialog}
    </>
  );
}
