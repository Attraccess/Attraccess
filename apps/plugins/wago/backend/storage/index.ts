import { definePluginStorage, step } from '@attraccess/plugins-backend-sdk';
import { WAGO_LEGACY_MIGRATIONS } from './legacy-migrations';
import type { WagoStorage, WagoStorageHost } from './rows';
import {
  wagoBaselineTables,
  wagoControllerSequenceField,
  wagoLeaseDeadlineField,
  wagoRemovedFields,
  wagoRemovedTables,
  wagoSetupFields,
  wagoTables,
  wagoVariantFields,
} from './tables';

/**
 * The WAGO plugin's storage: baseline version 1 is the table layout the nineteen 1.x TypeORM migrations produced, so
 * installed databases are adopted in place (see `adoption.legacyMigrations`). Version 2 turns the lease deadlines into
 * timestamps, version 3 widens the controller sequence, version 4 records each controller's CC100 variant,
 * version 5 adds the columns of the repeatable setup attempt, version 6 removes what the former update, rotation and
 * connection-change procedures kept.
 */
export const wagoStorage = definePluginStorage({
  tables: wagoTables,
  migrations: [
    {
      version: 1,
      name: 'baseline',
      steps: Object.entries(wagoBaselineTables).map(([name, definition]) => step.createTable(name, definition)),
    },
    {
      // The baseline's integer lease deadlines overflow PostgreSQL's 32-bit integer with epoch milliseconds, so no
      // lease could ever be taken. Leases are transient: replacing the columns drops nothing worth keeping.
      version: 2,
      name: 'lease-deadlines-as-timestamps',
      steps: ['deviceOperations', 'management'].flatMap((name) => [
        step.dropColumn(name, 'leaseUntil'),
        step.addColumn(name, 'leaseUntil', wagoLeaseDeadlineField),
      ]),
    },
    {
      // Discovery announces `Date.now()` as its sequence, which the baseline's 32-bit integer cannot store, so no
      // controller could ever be discovered. The sequence only orders legacy heartbeats; restarting it at 0 is safe.
      version: 3,
      name: 'controller-sequence-as-decimal',
      steps: [
        step.dropColumn('controllers', 'lastSequence'),
        step.addColumn('controllers', 'lastSequence', wagoControllerSequenceField),
      ],
    },
    {
      // Before version 4 only the 751-9301 could be commissioned: the column default fills every existing controller
      // and session with it. New sessions store null until delivery reads the model from the controller.
      version: 4,
      name: 'cc100-variants',
      steps: [
        step.addColumn('controllers', 'controllerModel', wagoVariantFields.controllerModel),
        step.addColumn('commissioningSessions', 'controllerModel', wagoVariantFields.sessionModel),
        step.addColumn('commissioningSessions', 'hostKeyType', wagoVariantFields.sessionHostKeyType),
      ],
    },
    {
      // Setups became one repeatable attempt. Rows of the old state machine keep their data; the plugin turns the
      // unfinished ones into failed setups when it starts (see `setup/upgrade.ts`).
      version: 5,
      name: 'setup-attempts',
      steps: Object.entries(wagoSetupFields).map(([name, definition]) =>
        step.addColumn('commissioningSessions', name, definition),
      ),
    },
    {
      // Devices, configurations, history and flow references stay. Controllers set up before keep only their
      // registration: their stored access is of the old kind, so they are offered to be set up again.
      version: 6,
      name: 'simpler-controller-management',
      steps: [
        ...wagoRemovedTables.map((name) => step.dropTable(name)),
        ...Object.entries(wagoRemovedFields).flatMap(([name, fields]) =>
          Object.keys(fields).map((field) => step.dropColumn(name, field)),
        ),
        step.createTable('controllerChanges', wagoTables.controllerChanges),
        // A server stopped mid-operation leaves its lease behind, for up to half an hour before this version. Nothing
        // of it runs after the upgrade, so no controller stays blocked by it.
        step.dropColumn('deviceOperations', 'leaseUntil'),
        step.addColumn('deviceOperations', 'leaseUntil', wagoLeaseDeadlineField),
      ],
    },
  ],
  adoption: { legacyMigrations: WAGO_LEGACY_MIGRATIONS, namespace: 'wago' },
});

/** Opens the record port of every WAGO table. Cheap: call it once per service. */
export function openWagoStorage(context: WagoStorageHost): WagoStorage {
  return context.storage.open(wagoStorage) as unknown as WagoStorage;
}

export { WAGO_LEGACY_MIGRATIONS } from './legacy-migrations';
export { MAX_STORED_SEQUENCE, wagoBaselineTables, wagoTables } from './tables';
export * from './rows';
export type { TypedInsert, TypedRow, TypedTableApi } from './typed';
