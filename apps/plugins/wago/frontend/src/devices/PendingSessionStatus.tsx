import { Chip } from '@heroui/react';
import type { CommissioningSession } from '../api/client';
import { useWagoTranslations } from '../i18n';

/** The status of a setup that has no controller yet. */
export function PendingSessionStatus({ session }: { session: CommissioningSession }) {
  const { t } = useWagoTranslations();
  return (
    <Chip color={session.failureReason ? 'warning' : 'default'} size="sm" variant="soft">
      {t(
        session.state === 'revoked'
          ? 'runtimeManagement.recoveryAvailable'
          : session.failureReason
            ? 'controllers.attention'
            : 'controllers.enrolling',
      )}
    </Chip>
  );
}
