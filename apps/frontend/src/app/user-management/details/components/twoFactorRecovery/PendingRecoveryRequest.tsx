import { useState } from 'react';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import {
  type ApiError,
  type IssueRecoveryResultDto,
  type RecoveryOverviewDto,
  TwoFactorRecoveryRequestStatus,
  useApproveUserTwoFactorRecovery,
  useIssueApprovedUserTwoFactorRecovery,
  useRejectUserTwoFactorRecovery,
} from '@attraccess/react-query-client';
import {
  Button,
  type ConfirmableActivatorProps,
  ConfirmableButton,
  useDateTimeFormatter,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useAuth } from '../../../../../hooks/useAuth';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import { normalizeRecoveryText } from './normalizeRecoveryText';
import { useInvalidateRecoveryOverview } from './useInvalidateRecoveryOverview';
import en from './en.json';
import de from './de.json';

const MIN_NOTE = 3;

interface PendingRecoveryRequestProps {
  userId: number;
  overview: RecoveryOverviewDto;
  /** The approved request's one-time code was issued. */
  onIssued: (result: IssueRecoveryResultDto) => void;
}

/** The open recovery request of a user: who asked, why, and approve / reject / issue the code for those who may. */
export function PendingRecoveryRequest({ userId, overview, onIssued }: Readonly<PendingRecoveryRequestProps>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const { user: me } = useAuth();
  const formatDateTime = useDateTimeFormatter();
  const invalidate = useInvalidateRecoveryOverview();
  const [note, setNote] = useState('');
  const [noteInvalid, setNoteInvalid] = useState(false);

  const onError = (error: unknown) =>
    toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
  const approve = useApproveUserTwoFactorRecovery(undefined, { onError });
  const reject = useRejectUserTwoFactorRecovery(undefined, { onError });
  const issue = useIssueApprovedUserTwoFactorRecovery(undefined, {
    onSuccess: (result) => {
      void invalidate();
      onIssued(result);
    },
    onError,
  });

  const request = overview.pendingRequest;
  if (!request) return null;

  const resetNote = () => {
    setNote('');
    setNoteInvalid(false);
  };

  const decide = (decision: 'approved' | 'rejected') => async () => {
    const cleanNote = normalizeRecoveryText(note);
    if (cleanNote.length < MIN_NOTE) {
      setNoteInvalid(true);
      throw new Error('NoteTooShort');
    }
    const mutation = decision === 'approved' ? approve : reject;
    await mutation.mutateAsync({ path: { userId, requestId: request.id }, body: { note: cleanNote.text } });
    resetNote();
    toast.success({ title: t(`request.decision.${decision}`) });
    await invalidate();
  };

  const noteField = (
    <TextField
      value={note}
      onChange={(value) => {
        setNote(value);
        setNoteInvalid(false);
      }}
      isInvalid={noteInvalid}
      autoFocus
    >
      <Label>{t('request.decision.noteLabel')}</Label>
      <Input maxLength={500} data-cy="two-factor-recovery-decision-note" />
      <Description>{t('request.decision.noteHelp')}</Description>
      <FieldError>{t('request.decision.noteInvalid')}</FieldError>
    </TextField>
  );
  const message = (key: string) => (
    <div className="flex flex-col gap-3">
      <p>{t(key)}</p>
      {noteField}
    </div>
  );

  // Each decision dialog starts with an empty note, also after the other one was cancelled.
  const activator = (variant: 'primary' | 'secondary') => (open: () => void, props: ConfirmableActivatorProps) => (
    <Button
      variant={variant}
      onPress={() => {
        resetNote();
        open();
      }}
      isDisabled={props.isDisabled}
      isPending={props.isPending}
      data-cy={props['data-cy']}
    >
      {props.label}
    </Button>
  );

  const isOwn = me?.id === request.requesterId;
  const date = (value: string | Date | null) => String(formatDateTime(value));

  return (
    <div className="flex flex-col gap-2" data-cy="two-factor-recovery-request">
      <div className="text-sm font-medium">{t('request.title')}</div>
      <p className="text-sm">
        {t('request.requestedBy', {
          name: request.requesterName,
          method: t(`request.method.${request.method}`),
        })}
      </p>
      <p className="text-sm text-default-500 break-words">{t('request.reason', { reason: request.reason })}</p>
      <p className="text-sm text-default-500">
        {request.status === TwoFactorRecoveryRequestStatus.PENDING
          ? t(isOwn ? 'request.pendingOwn' : 'request.pending', { date: date(request.expiresAt) })
          : t(overview.canIssueApproved ? 'request.approved' : 'request.approvedOther', {
              date: date(request.approvalExpiresAt),
            })}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        {request.status === TwoFactorRecoveryRequestStatus.PENDING && overview.canDecide && (
          <>
            <ConfirmableButton
              label={t('actions.reject')}
              status="warning"
              isPending={reject.isPending}
              confirm={{ title: t('request.decision.rejectTitle'), message: message('request.decision.rejectMessage') }}
              onConfirm={decide('rejected')}
              renderActivator={activator('secondary')}
              data-cy="two-factor-recovery-reject-button"
            />
            <ConfirmableButton
              label={t('actions.approve')}
              status="info"
              isPending={approve.isPending}
              renderActivator={activator('primary')}
              confirm={{
                title: t('request.decision.approveTitle'),
                message: message('request.decision.approveMessage'),
              }}
              onConfirm={decide('approved')}
              data-cy="two-factor-recovery-approve-button"
            />
          </>
        )}
        {request.status === TwoFactorRecoveryRequestStatus.APPROVED && overview.canIssueApproved && (
          <ConfirmableButton
            label={t('actions.showCode')}
            status="warning"
            isPending={issue.isPending}
            buttonProps={{ variant: 'primary' }}
            confirm={{ title: t('request.issue.title'), message: t('request.issue.message') }}
            onConfirm={() => issue.mutateAsync({ path: { userId, requestId: request.id } })}
            data-cy="two-factor-recovery-show-code-button"
          />
        )}
      </div>
    </div>
  );
}
