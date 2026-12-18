// Keeps revision history and rollback accessible outside the live panel.
// FEATURE: WAGO controller history retains existing revision and rollback protections.
import { useWagoTranslations } from '../i18n';
import { ControllerRevisions } from './ControllerRevisions';

/** The History tab of a controller. `deviceId` is the ID of the controller. */
export function ControllerHistory({ deviceId }: { deviceId: string }) {
  const { t } = useWagoTranslations();
  const id = Number(deviceId);
  if (!Number.isSafeInteger(id) || id < 1) return <p role="alert">{t('configuration.invalidController')}</p>;
  return <ControllerRevisions key={id} controllerId={id} />;
}
