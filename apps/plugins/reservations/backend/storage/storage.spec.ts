import { RESERVATIONS_LEGACY_DDL } from '../testing/legacy-ddl.fixture';
import { compareBaselineWithLegacy } from '../testing/legacy-layout.test-utils';
import { RESERVATIONS_BASELINE_TABLES, RESERVATIONS_LEGACY_MIGRATIONS, reservationsStorage } from './index';

describe('reservations storage baseline', () => {
  it('declares exactly the table layout the 1.x migrations produced', () => {
    const { legacy, declared } = compareBaselineWithLegacy(
      { ...reservationsStorage, tables: RESERVATIONS_BASELINE_TABLES },
      RESERVATIONS_LEGACY_DDL,
    );
    expect(Object.keys(declared)).toHaveLength(5);
    expect(declared).toEqual(legacy);
  });

  it('keeps every legacy table name as the physical name', () => {
    const physical = Object.values(RESERVATIONS_BASELINE_TABLES).map((definition) => definition.physicalName);
    expect(physical.sort()).toEqual([
      'reservations_global_settings',
      'reservations_ical_feed',
      'reservations_notice',
      'reservations_reservation',
      'reservations_resource_settings',
    ]);
  });

  it('adopts databases where both legacy migrations ran, and lists them in order', () => {
    expect(reservationsStorage.adoption?.legacyMigrations).toEqual([
      'CreateReservations1790000000000',
      'AddReservationStatusIndexes1790000000001',
    ]);
    expect(RESERVATIONS_LEGACY_MIGRATIONS).toHaveLength(2);
  });

  it('creates exactly the legacy tables in the version 1 baseline', () => {
    const [baseline] = reservationsStorage.migrations;
    expect(baseline.version).toBe(1);
    expect(baseline.steps).toEqual(
      Object.entries(RESERVATIONS_BASELINE_TABLES).map(([table, definition]) => ({
        op: 'createTable',
        table,
        definition,
      })),
    );
  });

  it('adds booking changes in version 2 without touching existing columns or rows', () => {
    const [, second, ...later] = reservationsStorage.migrations;
    expect(later).toEqual([]);
    expect(second.version).toBe(2);
    expect(second.steps?.map((s) => ('field' in s ? `${s.op} ${s.table}.${s.field}` : `${s.op} ${s.op}`))).toEqual([
      'addColumn reservations.changeCount',
      'addColumn reservations.changedAt',
      'createTable createTable',
    ]);
    // Existing rows get a value: the new columns are optional or have a default.
    for (const s of second.steps ?? []) {
      if (s.op === 'addColumn') expect(s.definition.nullable || s.definition.hasDefault).toBe(true);
    }
  });

  it('ends with the declared head layout', () => {
    const added = reservationsStorage.migrations[1].steps?.flatMap((s) => (s.op === 'addColumn' ? [s.field] : []));
    expect(Object.keys(reservationsStorage.tables.reservations.fields)).toEqual([
      ...Object.keys(RESERVATIONS_BASELINE_TABLES.reservations.fields),
      ...(added ?? []),
    ]);
    expect(Object.keys(reservationsStorage.tables).sort()).toEqual(
      [...Object.keys(RESERVATIONS_BASELINE_TABLES), 'changeRequests'].sort(),
    );
  });
});
