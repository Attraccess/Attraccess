import { StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import type { ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';
import { useShellyDevice } from './useShellyDevice';

/** Loads the plugin's record of the device the host page shows, and renders `children` with it. */
export function WithShellyDevice({
  deviceId,
  children,
}: {
  deviceId: string;
  children: (device: ShellyDevice, reload: () => Promise<void>) => ReactNode;
}) {
  const { t } = useShellyTranslations();
  const { device, loading, error, reload } = useShellyDevice(deviceId);

  if (error && !device) {
    return (
      <StatusAlert status="danger" title={t('devices.loadError')}>
        {error}
      </StatusAlert>
    );
  }
  if (loading && !device) return <TableDataLoadingIndicator />;
  if (!device) return <StatusAlert status="warning" title={t('device.notFound')} />;
  return <>{children(device, reload)}</>;
}
