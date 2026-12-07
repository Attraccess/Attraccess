import { definePluginStorage } from '@attraccess/plugins-backend-sdk';
import {
  ADMIN_PASSWORD_FIELDS,
  MQTT_PROVISIONING_FIELDS,
  SHELLY_LEGACY_MIGRATIONS,
  shellyBaselineTables,
  shellyStorage,
} from './storage';
import { SHELLY_LEGACY_DDL } from '../../testing/legacy-ddl.fixture';
import { compareBaselineWithLegacy } from '../../testing/legacy-layout.test-utils';

describe('shelly storage baseline', () => {
  it('declares exactly the table layout the 1.x migration produced', () => {
    const baseline = definePluginStorage({ tables: shellyBaselineTables, migrations: shellyStorage.migrations });
    const { legacy, declared } = compareBaselineWithLegacy(baseline, SHELLY_LEGACY_DDL);
    expect(declared).toEqual(legacy);
  });

  it('creates the baseline layout in version 1', () => {
    expect(shellyStorage.migrations[0].steps).toEqual([
      { op: 'createTable', table: 'devices', definition: shellyBaselineTables.devices },
    ]);
  });

  it('adopts databases that ran the only legacy migration', () => {
    expect(shellyStorage.adoption?.legacyMigrations).toEqual(['CreateShellyDevices1749470400000']);
    expect(SHELLY_LEGACY_MIGRATIONS).toHaveLength(1);
  });

  it('starts the neutral migrations with the baseline at version 1', () => {
    expect(shellyStorage.migrations.map((migration) => migration.version)).toEqual([1, 2, 3]);
  });
});

describe('shelly storage version 2 (admin password)', () => {
  const steps = shellyStorage.migrations[1].steps ?? [];

  it('only adds nullable columns, so existing rows keep their data and read as "no password stored"', () => {
    expect(steps.map((item) => item.op)).toEqual(['addColumn', 'addColumn', 'addColumn']);
    for (const item of steps) {
      if (item.op !== 'addColumn') throw new Error('unexpected step');
      expect(item.table).toBe('devices');
      expect(item.definition.nullable).toBe(true);
      expect(item.definition.default ?? null).toBeNull();
    }
  });

  it('turns the baseline into the declared head layout (with the version 3 columns)', () => {
    const added = Object.fromEntries(
      [...steps, ...(shellyStorage.migrations[2].steps ?? [])].map((item) =>
        item.op === 'addColumn' ? [item.field, item.definition] : ['', null],
      ),
    );
    expect({ ...shellyBaselineTables.devices.fields, ...added }).toEqual(shellyStorage.tables.devices.fields);
    expect(shellyStorage.tables.devices.indexes).toEqual(shellyBaselineTables.devices.indexes);
    expect(shellyStorage.tables.devices.physicalName).toBe('plugin_shelly_devices');
  });

  it('stores the password as ciphertext text with explicit column names', () => {
    expect(ADMIN_PASSWORD_FIELDS.adminPasswordEncrypted).toMatchObject({
      type: 'text',
      column: 'admin_password_encrypted',
    });
    expect(ADMIN_PASSWORD_FIELDS.adminUsername.column).toBe('admin_username');
    expect(ADMIN_PASSWORD_FIELDS.adminPasswordStatus.column).toBe('admin_password_status');
  });
});

describe('shelly storage version 3 (MQTT provisioning)', () => {
  const steps = shellyStorage.migrations[2].steps ?? [];

  it('only adds the nullable, non-secret broker identity columns', () => {
    expect(shellyStorage.migrations[2]).toMatchObject({ version: 3, name: 'mqtt-provisioning' });
    expect(steps).toEqual([
      {
        op: 'addColumn',
        table: 'devices',
        field: 'mqttProvisionedServerId',
        definition: MQTT_PROVISIONING_FIELDS.mqttProvisionedServerId,
      },
      {
        op: 'addColumn',
        table: 'devices',
        field: 'mqttProvisionedUsername',
        definition: MQTT_PROVISIONING_FIELDS.mqttProvisionedUsername,
      },
    ]);
    expect(MQTT_PROVISIONING_FIELDS.mqttProvisionedServerId).toMatchObject({
      type: 'integer',
      nullable: true,
      column: 'mqtt_provisioned_server_id',
    });
    expect(MQTT_PROVISIONING_FIELDS.mqttProvisionedUsername).toMatchObject({
      type: 'string',
      nullable: true,
      column: 'mqtt_provisioned_username',
    });
  });
});
