import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useShellyTranslations } from '../i18n';

/** Zigbee2MQTT kept the device although the Shelly has left Zigbee. */
export function StillListed({ deviceId }: Readonly<{ deviceId: string }>) {
  const { t } = useShellyTranslations();
  return (
    <StatusAlert status="warning">
      <span className="sh:wrap-anywhere">{t('zigbee.stillListed', { device: deviceId })}</span>
    </StatusAlert>
  );
}
