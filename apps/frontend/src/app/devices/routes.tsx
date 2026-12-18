import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { Navigate } from 'react-router-dom';
import { AddDevicePage } from './add/AddDevicePage';
import { DeviceDetailsPage } from './details/DeviceDetailsPage';
import { LegacyAddRedirect } from './legacy/LegacyAddRedirect';
import { LegacyCustomRedirect } from './legacy/LegacyCustomRedirect';
import { LegacyDetailsRedirect } from './legacy/LegacyDetailsRedirect';
import { DevicesPage } from './list/DevicesPage';
import { addDevicePath, NEW_DEVICE_PATH } from './shared/devicePaths';

const PERMISSION = 'resources.update';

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
