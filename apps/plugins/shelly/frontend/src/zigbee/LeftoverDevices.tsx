import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { useShellyTranslations } from '../i18n';
import type { JoinedDevice } from './api';

/** What "Back to Wi-Fi" could not tell apart from a foreign device, and therefore did not remove. */
export function LeftoverDevices({ devices }: { devices: JoinedDevice[] }) {
  const { t } = useShellyTranslations();
  return (
    <StatusAlert status="warning">
      <p>{t('zigbee.leftovers')}</p>
      <ul className="sh:list-disc sh:pl-5">
        {devices.map((device) => (
          <li key={device.deviceId}>
            <Link
              to={`/devices/zigbee2mqtt/${encodeURIComponent(device.deviceId)}`}
              className="sh:text-accent sh:underline sh:wrap-anywhere"
            >
              {[device.manufacturer, device.model, device.deviceId].filter(Boolean).join(' · ')}
            </Link>
          </li>
        ))}
      </ul>
    </StatusAlert>
  );
}
