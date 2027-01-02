// The History tab of a controller: every applied version, and restoring one.
// FEATURE: WAGO controller history restores an earlier configuration as unapplied changes.
import { useWagoTranslations } from '../i18n';
import { ConfigurationHistory } from '../configuration/ConfigurationHistory';

/** The History tab of a controller. `deviceId` is the ID of the controller. */
export function ControllerHistory({ deviceId }: { deviceId: string }) {
  const { t } = useWagoTranslations();
  const id = Number(deviceId);
  if (!Number.isSafeInteger(id) || id < 1) return <p role="alert">{t('configuration.invalidController')}</p>;
  return <ConfigurationHistory key={id} controllerId={id} />;
}
