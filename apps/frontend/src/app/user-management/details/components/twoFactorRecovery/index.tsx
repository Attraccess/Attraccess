import { useState } from 'react';
import { Chip } from '@heroui/react';
import {
  type IssueRecoveryResultDto,
  TwoFactorRecoveryOutcome,
  useGetUserTwoFactorRecovery,
} from '@attraccess/react-query-client';
import { Button, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useAuth } from '../../../../../hooks/useAuth';
import { useKeepFocus } from '../useKeepFocus';
import { PendingRecoveryRequest } from './PendingRecoveryRequest';
import { RecoverTwoFactorModal } from './RecoverTwoFactorModal';
import { RecoveryCodeRevealDialog } from './RecoveryCodeRevealDialog';
import en from './en.json';
import de from './de.json';

interface TwoFactorRecoverySectionProps {
  userId: number;
}

/**
 * The two-factor sign-in of the user and its recovery by an administrator, shown in a drawer. Hidden without
 * `users.two-factor.reset`.
 */
export function TwoFactorRecoverySection({ userId }: Readonly<TwoFactorRecoverySectionProps>) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const { user: me, hasPermission } = useAuth();
  const formatDateTime = useDateTimeFormatter();
  const allowed = hasPermission('users.two-factor.reset');
  const { data: overview } = useGetUserTwoFactorRecovery({ path: { userId } }, undefined, { enabled: allowed });
  const [isRecovering, setIsRecovering] = useState(false);
  const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null);

  // Approving, rejecting and the code dialog remove the button they were started from.
  useKeepFocus(overview && `${overview.pendingRequest?.status ?? 'none'} ${!!issued}`);

  if (!allowed || !overview) return null;

  const isSelf = me?.id === userId;
  const date = (value: string | Date | null) => String(formatDateTime(value));
  const blockedNote = overview.ssoUser
    ? t('notes.sso')
    : !overview.totpEnabled
      ? t('notes.notEnabled')
      : isSelf
        ? t('notes.self')
        : null;
  // Another recovery replaces an open request or code, so those do not block it.
  const canRecover = !overview.blockedUntil;

  const showIssued = (result: IssueRecoveryResultDto) => {
    if (result.outcome === TwoFactorRecoveryOutcome.ISSUED && result.code && result.expiresAt) {
      setIssued({ code: result.code, expiresAt: result.expiresAt });
    } else {
      toast.success({ title: t('modal.requested') });
    }
  };

  return (
    <div data-cy="user-details-two-factor-section">
      <div className="flex flex-col gap-4">
        <Chip color={overview.totpEnabled ? 'success' : 'default'} variant="soft" size="sm" className="self-start">
          {t(overview.totpEnabled ? 'status.totpEnabled' : 'status.totpDisabled')}
        </Chip>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          <dt className="text-default-500">{t('status.codes')}</dt>
          <dd data-cy="user-details-two-factor-codes-left">{overview.recoveryCodesRemaining}</dd>
          <dt className="text-default-500">{t('status.activeCode')}</dt>
          <dd data-cy="user-details-two-factor-active-code">
            {overview.activeCode
              ? t('status.activeCodeUntil', { date: date(overview.activeCode.expiresAt) })
              : t('status.activeCodeNone')}
          </dd>
        </dl>
        {overview.recoveryPending && <p className="text-sm text-warning">{t('status.recoveryPending')}</p>}
        {blockedNote && <p className="text-sm text-default-500">{blockedNote}</p>}
        {overview.blockedUntil && (
          <p className="text-sm text-warning">{t('notes.blocked', { date: date(overview.blockedUntil) })}</p>
        )}
        {overview.inPersonOnlyUntil && (
          <p className="text-sm text-default-500">
            {t('notes.inPersonOnly', { date: date(overview.inPersonOnlyUntil) })}
          </p>
        )}

        <PendingRecoveryRequest userId={userId} overview={overview} onIssued={showIssued} />

        {!blockedNote && (
          <div className="flex w-full justify-end">
            <Button
              variant="secondary"
              isDisabled={!canRecover}
              onPress={() => setIsRecovering(true)}
              data-cy="user-details-two-factor-recover-button"
            >
              {t('actions.recover')}
            </Button>
          </div>
        )}
      </div>

      {isRecovering && (
        <RecoverTwoFactorModal
          userId={userId}
          overview={overview}
          onClose={() => setIsRecovering(false)}
          onResult={(result) => {
            setIsRecovering(false);
            showIssued(result);
          }}
        />
      )}
      {issued && <RecoveryCodeRevealDialog {...issued} onClose={() => setIssued(null)} />}
    </div>
  );
}
