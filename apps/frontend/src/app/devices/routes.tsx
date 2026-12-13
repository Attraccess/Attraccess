import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { DeviceDetailsPage } from './details/DeviceDetailsPage';
import { EditDevicePage } from './form/EditDevicePage';
import { DevicesPage } from './list/DevicesPage';
import { FindDevicesPage } from './start/FindDevicesPage';
import { NewDevicePage } from './start/NewDevicePage';

const PERMISSION = 'resources.update';

export const devicesRoutes: RouteConfig[] = [
  { path: '/devices', element: <DevicesPage />, authRequired: PERMISSION },
  { path: '/devices/custom/new', element: <NewDevicePage />, authRequired: PERMISSION },
  { path: '/devices/custom/find', element: <FindDevicesPage />, authRequired: PERMISSION },
  { path: '/devices/custom/:deviceId/edit', element: <EditDevicePage />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/details', element: <DeviceDetailsPage />, authRequired: PERMISSION },
];
