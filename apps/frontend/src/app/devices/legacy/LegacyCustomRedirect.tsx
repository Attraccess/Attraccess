import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useDevicesGetAll } from '@attraccess/react-query-client';
import { Spinner } from '@heroui/react';
import { Navigate, useParams } from 'react-router-dom';
import { DEVICES_PATH, devicePath } from '../shared/devicePaths';
import de from './de.json';
import en from './en.json';

/** `/devices/custom/:id...` of before: the device is an HTTP or an MQTT device now, and the API tells which. */
export function LegacyCustomRedirect({ tab }: Readonly<{ tab?: string }>) {
  const { t } = useTranslations({ en, de });
  const { deviceId = '' } = useParams();
  const { data, isError } = useDevicesGetAll({}, undefined, { staleTime: 60_000 });
  if (isError) return <Navigate replace to={DEVICES_PATH} />;
  if (!data) return <Spinner aria-label={t('opening')} />;
  // A split device lives on as two devices; the one that kept the ID is the one to open.
  const device = data.devices.find(({ id }) => id === deviceId);
  return <Navigate replace to={device ? devicePath(device, tab) : DEVICES_PATH} />;
}
