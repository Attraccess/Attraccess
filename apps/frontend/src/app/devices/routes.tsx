import type { RouteConfig } from '@attraccess/plugins-frontend-sdk';
import { AddDevicePage } from './add/AddDevicePage';
import { DeviceDetailsPage } from './details/DeviceDetailsPage';
import { DevicesPage } from './list/DevicesPage';
import { DuplicatesPage } from './replace/DuplicatesPage';
import { ReplaceMqttDevicePage } from './replace/ReplaceMqttDevicePage';
import { DUPLICATES_PATH } from './replace/replacePaths';

const PERMISSION = 'resources.update';

export const devicesRoutes: RouteConfig[] = [
  { path: '/devices', element: <DevicesPage />, authRequired: PERMISSION },
  { path: '/devices/new', element: <DevicesPage isPickerOpen />, authRequired: PERMISSION },
  { path: '/devices/new/:provider', element: <AddDevicePage />, authRequired: PERMISSION },
  { path: DUPLICATES_PATH, element: <DuplicatesPage />, authRequired: PERMISSION },
  { path: '/devices/mqtt/:deviceId/replace', element: <ReplaceMqttDevicePage />, authRequired: PERMISSION },
  { path: '/devices/:provider/:deviceId/*', element: <DeviceDetailsPage />, authRequired: PERMISSION },
];
