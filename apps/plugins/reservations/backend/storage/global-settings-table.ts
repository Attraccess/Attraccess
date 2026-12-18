import { f, table } from '@attraccess/plugins-backend-sdk';

/** Plugin-wide key/value settings. The `timezone` row of older versions is no longer read: the server zone applies. */
export const globalSettingsTable = table(
  { key: f.string(), value: f.text() },
  { primaryKey: ['key'], physicalName: 'reservations_global_settings' },
);
