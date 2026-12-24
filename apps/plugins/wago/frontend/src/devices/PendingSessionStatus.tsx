import { Chip } from '@heroui/react';
import type { CommissioningSession } from '../api/client';
import { isClaimRetryPending } from '../commissioning/model';
import { useWagoTranslations } from '../i18n';

/** The status of a setup that has no controller yet. */
export function PendingSessionStatus({ session }: { session: CommissioningSession }) {
  const { t } = useWagoTranslations();
  // A claim that is repeated by itself needs nobody.
  const needsAttention = Boolean(session.failureReason) && !isClaimRetryPending(session);
  return (
    <Chip color={needsAttention ? 'warning' : 'default'} size="sm" variant="soft">
      {t(
        session.state === 'revoked'
          ? 'runtimeManagement.recoveryAvailable'
          : needsAttention
            ? 'controllers.attention'
            : 'controllers.enrolling',
      )}
    </Chip>
  );
}
