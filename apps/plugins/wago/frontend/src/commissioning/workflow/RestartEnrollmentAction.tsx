import { Button } from '@attraccess/plugins-frontend-ui';
import type { CommissioningSession } from '../../api/client';
import { useWagoTranslations } from '../../i18n';
import type { SshCredentials } from '../model';
import { useCanRestartEnrollment } from './useCanRestartEnrollment';

export function RestartEnrollmentAction({
  session,
  credentials,
  isLoading,
  isRestarting,
  onRestart,
}: {
  session: CommissioningSession | null;
  credentials: SshCredentials;
  isLoading: boolean;
  isRestarting: boolean;
  onRestart: () => void;
}) {
  const { t } = useWagoTranslations();
  if (!useCanRestartEnrollment(session)) return null;
  return (
    <Button
      variant="primary"
      isPending={isRestarting}
      isDisabled={isLoading || !credentials.username.trim() || !credentials.password}
      onPress={onRestart}
    >
      {t('commissioningUI.restartEnrollment')}
    </Button>
  );
}
