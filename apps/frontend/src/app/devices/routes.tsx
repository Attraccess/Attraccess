import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { AddDevicePage } from './add/AddDevicePage';
import { DeviceDetailsPage } from './details/DeviceDetailsPage';
import { DevicesPage } from './list/DevicesPage';

const PERMISSION = 'resources.update';

export const devicesRoutes: RouteConfig[] = [
  { path: '/devices', element: <DevicesPage />, authRequired: PERMISSION },
  { path: '/devices/new', element: <DevicesPage isPickerOpen />, authRequired: PERMISSION },
  { path: '/devices/new/:provider', element: <AddDevicePage />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/*', element: <DeviceDetailsPage />, authRequired: PERMISSION },
];
