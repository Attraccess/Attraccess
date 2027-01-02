import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { LeftoverLogin } from '../../../shared/management';
import { useWagoTranslations } from '../i18n';
import { LeftoverLoginList } from './LeftoverLoginList';

/**
 * Names the MQTT logins a removal could not delete. A page of its own: the device page drops the controller's card as
 * soon as the controller is gone.
 */
export function ControllerRemovedPage() {
  const { t } = useWagoTranslations();
  const navigate = useNavigate();
  const logins = (useLocation().state as { logins?: LeftoverLogin[] } | null)?.logins ?? [];
  if (!logins.length) return <Navigate replace to="/devices" />;
  return (
    <StatusDialog
      isOpen
      status="warning"
      title={t('remove.leftoverTitle')}
      onClose={() => navigate('/devices', { replace: true })}
    >
      <LeftoverLoginList logins={logins} />
    </StatusDialog>
  );
}
