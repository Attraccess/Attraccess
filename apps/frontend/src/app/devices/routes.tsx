import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { useDevicesGetAll } from '@attraccess/react-query-client';
import { Spinner } from '@heroui/react';
import { Navigate, useParams } from 'react-router-dom';
import { AddDevicePage } from './add/AddDevicePage';
import { DeviceDetailsPage } from './details/DeviceDetailsPage';
import { DevicesPage } from './list/DevicesPage';
import { addDevicePath, DEVICES_PATH, devicePath, NEW_DEVICE_PATH } from './shared/devicePaths';

const PERMISSION = 'resources.update';

/** The address of before: `/devices/:provider/:deviceId/details` is the device page now. */
function LegacyDetailsRedirect() {
  const { provider = '', deviceId = '' } = useParams();
  return <Navigate replace to={devicePath({ provider, id: deviceId })} />;
}

/** `/devices/custom/:id...` of before: the device is an HTTP or an MQTT device now, and the API tells which. */
function LegacyCustomRedirect({ tab }: Readonly<{ tab?: string }>) {
  const { deviceId = '' } = useParams();
  const { data, isError } = useDevicesGetAll({}, undefined, { staleTime: 60_000 });
  if (isError) return <Navigate replace to={DEVICES_PATH} />;
  if (!data) return <Spinner aria-label="" />;
  // A split device lives on as two devices; the one that kept the ID is the one to open.
  const device = data.devices.find(({ id }) => id === deviceId);
  return <Navigate replace to={device ? devicePath(device, tab) : DEVICES_PATH} />;
}

function LegacyAddRedirect() {
  const { provider = '' } = useParams();
  return <Navigate replace to={addDevicePath(provider)} />;
}

export const devicesRoutes: RouteConfig[] = [
  { path: '/devices', element: <DevicesPage />, authRequired: PERMISSION },
  { path: '/devices/new', element: <DevicesPage isPickerOpen />, authRequired: PERMISSION },
  { path: '/devices/new/:provider', element: <AddDevicePage />, authRequired: PERMISSION },
  // The add URLs of before: `/devices/new/:provider/:option` is the add page of the provider.
  { path: '/devices/new/:provider/:option', element: <LegacyAddRedirect />, authRequired: PERMISSION },
  { path: '/devices/custom/new', element: <Navigate replace to={NEW_DEVICE_PATH} />, authRequired: PERMISSION },
  {
    path: '/devices/custom/find',
    element: <Navigate replace to={addDevicePath('mqtt')} />,
    authRequired: PERMISSION,
  },
  {
    path: '/devices/custom/:deviceId/edit',
    element: <LegacyCustomRedirect tab="settings" />,
    authRequired: PERMISSION,
  },
  { path: '/devices/custom/:deviceId/details', element: <LegacyCustomRedirect />, authRequired: PERMISSION },
  { path: '/devices/custom/:deviceId', element: <LegacyCustomRedirect />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/details', element: <LegacyDetailsRedirect />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/*', element: <DeviceDetailsPage />, authRequired: PERMISSION },
];
