import { FrontPanel } from '../front-panel/FrontPanel';
import { useWagoTranslations } from '../i18n';

/** The Configuration tab of a controller: its terminals, Modbus devices and the working copy. */
export function WagoConfigurationTab({ deviceId }: { deviceId: string }) {
  const { t } = useWagoTranslations();
  const id = Number(deviceId);
  if (!Number.isSafeInteger(id) || id < 1) return <p role="alert">{t('configuration.invalidController')}</p>;
  return <FrontPanel key={id} controllerId={id} />;
}
