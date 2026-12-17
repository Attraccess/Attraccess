import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { Navigate, useParams } from 'react-router-dom';
import { AddDevicePage } from './add/AddDevicePage';
import { DeviceDetailsPage } from './details/DeviceDetailsPage';
import { DevicesPage } from './list/DevicesPage';
import { addDevicePath, devicePath } from './shared/devicePaths';

const PERMISSION = 'resources.update';

/** The address of before: `/devices/:provider/:deviceId/details` is the device page now. */
function LegacyDetailsRedirect() {
  const { provider = '', deviceId = '' } = useParams();
  return <Navigate replace to={devicePath({ provider, id: deviceId })} />;
}

function LegacyEditRedirect() {
  const { deviceId = '' } = useParams();
  return <Navigate replace to={devicePath({ provider: 'custom', id: deviceId }, 'settings')} />;
}

export const devicesRoutes: RouteConfig[] = [
  { path: '/devices', element: <DevicesPage />, authRequired: PERMISSION },
  { path: '/devices/new', element: <DevicesPage isPickerOpen />, authRequired: PERMISSION },
  { path: '/devices/new/:provider/:option', element: <AddDevicePage />, authRequired: PERMISSION },
  {
    path: '/devices/custom/new',
    element: <Navigate replace to={addDevicePath('custom', 'new')} />,
    authRequired: PERMISSION,
  },
  {
    path: '/devices/custom/find',
    element: <Navigate replace to={addDevicePath('custom', 'find')} />,
    authRequired: PERMISSION,
  },
  { path: '/devices/custom/:deviceId/edit', element: <LegacyEditRedirect />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/details', element: <LegacyDetailsRedirect />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/*', element: <DeviceDetailsPage />, authRequired: PERMISSION },
];
