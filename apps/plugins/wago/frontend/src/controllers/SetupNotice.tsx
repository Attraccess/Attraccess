import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { CommissioningSession } from '../api/client';
import { canRecover, isClaimInterrupted, isClaimRetryPending } from '../commissioning/model';
import { useEnrollmentExpired } from '../commissioning/workflow/useEnrollmentExpired';
import { useWagoTranslations } from '../i18n';

interface SetupNoticeProps {
  session: CommissioningSession;
  /** The controller is enrolled: whatever became of the setup's own enrollment no longer matters. */
  claimed: boolean;
}

/** What a setup that did not go through needs next, or its saved failure. */
export function SetupNotice({ session, claimed }: SetupNoticeProps) {
  const { t, tBackendMessage } = useWagoTranslations();
  const expired = useEnrollmentExpired(session);
  if (expired && !claimed)
    return (
      <StatusAlert status="warning" title={t('commissioningUI.enrollmentExpired')}>
        {t(canRecover(session) ? 'commissioningUI.enrollmentExpiredDescription' : 'commissioningUI.newSessionNext')}
      </StatusAlert>
    );
  const retrying = isClaimRetryPending(session) && !claimed;
  if (retrying || isClaimInterrupted(session))
    return (
      <StatusAlert status={retrying ? 'default' : 'warning'} title={tBackendMessage(session.progressStep ?? '')}>
        {tBackendMessage(session.progressDetail ?? '')}
      </StatusAlert>
    );
  return session.failureReason ? <p role="alert">{tBackendMessage(session.failureReason)}</p> : null;
}
