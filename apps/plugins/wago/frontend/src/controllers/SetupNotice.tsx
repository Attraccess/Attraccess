import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { AUTOMATIC_CLAIM_FAILED } from '../../../backend/commissioning/sessions/claim-failure';
import type { CommissioningSession, WagoController } from '../api/client';
import { canRecover, isClaimInterrupted, isClaimRetryPending } from '../commissioning/model';
import { useEnrollmentExpired } from '../commissioning/workflow/useEnrollmentExpired';
import { useWagoTranslations } from '../i18n';

interface SetupNoticeProps {
  session: CommissioningSession;
  controller: Pick<WagoController, 'trustState' | 'connectivity'> | null;
}

/** What a setup that did not go through needs next, or its saved failure. */
export function SetupNotice({ session, controller }: SetupNoticeProps) {
  const { t, tBackendMessage } = useWagoTranslations();
  const expired = useEnrollmentExpired(session);
  const interrupted = isClaimInterrupted(session);
  const claimFailure = session.failureReason === AUTOMATIC_CLAIM_FAILED;
  // The controller was claimed after all: by hand, or because the interrupted claim did reach it.
  const claimed = controller?.trustState === 'claimed' && session.state === 'awaiting_discovery';
  if (claimed ? claimFailure : interrupted && controller?.connectivity === 'online') return null;
  if (expired && !claimed)
    return (
      <StatusAlert status="warning" title={t('commissioningUI.enrollmentExpired')}>
        <p>
          {t(canRecover(session) ? 'commissioningUI.enrollmentExpiredDescription' : 'commissioningUI.newSessionNext')}
        </p>
        {session.failureReason && !claimFailure && <p>{tBackendMessage(session.failureReason)}</p>}
      </StatusAlert>
    );
  const retrying = isClaimRetryPending(session);
  if (retrying || interrupted)
    return (
      <StatusAlert status={retrying ? 'default' : 'warning'} title={tBackendMessage(session.progressStep ?? '')}>
        {tBackendMessage(session.progressDetail ?? '')}
      </StatusAlert>
    );
  return session.failureReason ? <p role="alert">{tBackendMessage(session.failureReason)}</p> : null;
}
