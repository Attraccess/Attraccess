// Storage declaration of the reservations plugin (SDK 2.0 plugin storage).
//
// Version 1 is the baseline: exactly the five tables the 1.x TypeORM migrations produced (`CreateReservations...`
// plus the scheduler status indexes of `AddReservationStatusIndexes...`), with their names, camelCase columns,
// defaults, indexes and uniques. Installed databases that ran both legacy migrations are adopted in place.
import {
  definePluginStorage,
  step,
  type PluginContext,
  type PluginStorageTablesApi,
} from '@attraccess/plugins-backend-sdk';
import { changeRequestTable } from './change-request-table';
import { globalSettingsTable } from './global-settings-table';
import { icalFeedTable } from './ical-feed-table';
import { noticeTable } from './notice-table';
import { RESERVATION_CHANGE_FIELDS, reservationBaselineTable, reservationTable } from './reservation-table';
import { resourceSettingsTable } from './resource-settings-table';

/** Class names of every TypeORM migration the 1.x plugin shipped (adoption of existing installations). */
export const RESERVATIONS_LEGACY_MIGRATIONS = [
  'CreateReservations1790000000000',
  'AddReservationStatusIndexes1790000000001',
] as const;

/** The tables as version 1 creates them. Later changes go into later migrations, never in here. */
export const RESERVATIONS_BASELINE_TABLES = {
  reservations: reservationBaselineTable,
  resourceSettings: resourceSettingsTable,
  globalSettings: globalSettingsTable,
  icalFeeds: icalFeedTable,
  notices: noticeTable,
};

const tables = { ...RESERVATIONS_BASELINE_TABLES, reservations: reservationTable, changeRequests: changeRequestTable };

export const reservationsStorage = definePluginStorage({
  tables,
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: Object.entries(RESERVATIONS_BASELINE_TABLES).map(([name, definition]) =>
        step.createTable(name, definition),
      ),
    },
    {
      version: 2,
      name: 'booking-changes',
      steps: [
        ...Object.entries(RESERVATION_CHANGE_FIELDS).map(([name, field]) =>
          step.addColumn('reservations', name, field),
        ),
        step.createTable('changeRequests', changeRequestTable),
      ],
    },
  ],
  adoption: { legacyMigrations: RESERVATIONS_LEGACY_MIGRATIONS, namespace: 'reservations' },
});

export type ReservationsTables = PluginStorageTablesApi<typeof reservationsStorage.tables>;

const opened = new WeakMap<PluginContext, ReservationsTables>();

/**
 * The record-port APIs of the plugin's tables, opened on first use (plugin providers are built before the storage is
 * served) and kept per context.
 */
export function tablesOf(context: PluginContext): ReservationsTables {
  let tables = opened.get(context);
  if (!tables) {
    tables = context.storage.open(reservationsStorage);
    opened.set(context, tables);
  }
  return tables;
}
