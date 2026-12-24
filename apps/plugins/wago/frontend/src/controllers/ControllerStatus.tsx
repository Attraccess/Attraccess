import { Chip } from '@heroui/react';
import type { CommissioningSession, RuntimeUpdateStatus, WagoController } from '../api/client';
import { useCommissioningVerification } from '../commissioning/status/useCommissioningVerification';
import { useEnrollmentExpired } from '../commissioning/workflow/useEnrollmentExpired';
import { useWagoTranslations } from '../i18n';
import { controllerStatusLabel } from './controllerStatusLabel';

export function ControllerStatus({
  controller,
  session,
  status,
  unavailable,
}: {
  controller: WagoController;
  session: CommissioningSession | null;
  status?: RuntimeUpdateStatus;
  unavailable: boolean;
}) {
  const { t } = useWagoTranslations();
  const enrollmentExpired = useEnrollmentExpired(session);
  const checkingEnrollment = session?.state === 'awaiting_verification';
  const verification = useCommissioningVerification(checkingEnrollment ? session : { id: 0, state: 'revoked' });
  const { key, color } = controllerStatusLabel({
    controller,
    session,
    status,
    unavailable,
    enrollmentExpired,
    checkingEnrollment,
    verification,
  });
  return (
    <div className="wg:space-y-1">
      <Chip size="sm" variant="soft" color={color}>
        {t(key)}
      </Chip>
    </div>
  );
}
