import { Chip } from '@heroui/react';
import type { CommissioningSession } from '../api/client';
import { needsOperator } from '../commissioning/model';
import { useEnrollmentExpired } from '../commissioning/workflow/useEnrollmentExpired';
import { useWagoTranslations } from '../i18n';

/** The status of a setup that has no controller yet. */
export function PendingSessionStatus({ session }: { session: CommissioningSession }) {
  const { t } = useWagoTranslations();
  const expired = useEnrollmentExpired(session);
  const needsAttention = expired || needsOperator(session);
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
