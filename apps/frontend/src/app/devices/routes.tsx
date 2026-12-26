import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { Navigate } from 'react-router-dom';
import { AddDevicePage } from './add/AddDevicePage';
import { DeviceDetailsPage } from './details/DeviceDetailsPage';
import { DevicesPage } from './list/DevicesPage';
import { COMPANION_DEVICE_PROVIDER } from './shared/companionDeviceProvider';
import { DEVICES_PATH } from './shared/devicePaths';

const PERMISSION = 'resources.update';
const COMPANION_DEVICES_PATH = `${DEVICES_PATH}?provider=${COMPANION_DEVICE_PROVIDER}`;

export const devicesRoutes: RouteConfig[] = [
  { path: '/devices', element: <DevicesPage />, authRequired: PERMISSION },
  { path: '/devices/new', element: <DevicesPage isPickerOpen />, authRequired: PERMISSION },
  { path: '/devices/new/:provider', element: <AddDevicePage />, authRequired: PERMISSION },
  // The page Companion PCs had of their own, for bookmarks.
  { path: '/devices/companion', element: <Navigate replace to={COMPANION_DEVICES_PATH} />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/*', element: <DeviceDetailsPage />, authRequired: PERMISSION },
];
