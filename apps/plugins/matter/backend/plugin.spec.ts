import { MatterBluetoothController } from './ble/controller';
import { COMPATIBILITY_TABLE, minimumAttraccessVersion } from '@attraccess/matter-contract';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import plugin from './plugin';
import { MATTER_AUDIT_DOMAIN } from './connection/audit';
import { DEPLOYMENT_CONNECTION } from './connection/deployment-config';
import { MatterConnectionController } from './connection/controller';
import { MatterBatterySettingsController } from './battery/controller';
import { MatterOverviewController } from './devices/overview.controller';
import { MatterFabricController } from './fabric/controller';
import { MatterChangeBus } from './devices/change-bus';
import { MatterCommandsController } from './commands/controller';
import { MatterCommissioningController } from './commissioning/controller';
import { MatterDevicesController } from './devices/controller';
import { MatterCommandService } from './commands/command.service';
import { MatterIngestionService } from './devices/ingestion.service';
import { MatterLiveUpdatesService } from './devices/live-updates.service';
import { MatterFabricService } from './fabric/fabric.service';
import { MATTER_STORAGE } from './plugin-storage/tables';
import { fakeContext } from './testing/matter-harness.test-utils';

const read = (name: string) => JSON.parse(readFileSync(join(__dirname, '..', name), 'utf8'));

describe('matter plugin backend', () => {
  it('registers the controllers, the services, the storage definition and the audit domain', () => {
    const module = plugin.register({} as never);
    expect(module.controllers).toEqual([
      MatterConnectionController,
      MatterDevicesController,
      MatterCommandsController,
      MatterCommissioningController,
      MatterFabricController,
      MatterBluetoothController,
      MatterBatterySettingsController,
      MatterOverviewController,
    ]);
    expect(module.providers).toHaveLength(35);
    // The deployment's connection is read from the API's environment when the plugin starts (ATT-1000).
    const deployment = (module.providers as Array<{ provide?: unknown; useFactory?: () => unknown }>).find(
      (provider) => provider.provide === DEPLOYMENT_CONNECTION,
    );
    const saved = { url: process.env.MATTER_SIDECAR_URL, token: process.env.MATTER_SIDECAR_AUTH_TOKEN };
    try {
      process.env.MATTER_SIDECAR_URL = 'https://host.docker.internal:8581';
      process.env.MATTER_SIDECAR_AUTH_TOKEN = 'plugin-spec-token-0123456789abcdef012345';
      expect(deployment?.useFactory?.()).toMatchObject({ provided: true, trust: 'derived', problem: null });
    } finally {
      for (const [name, value] of [
        ['MATTER_SIDECAR_URL', saved.url],
        ['MATTER_SIDECAR_AUTH_TOKEN', saved.token],
      ] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    expect(plugin.flowNodes).toBeUndefined();
    expect(plugin.notificationCategories?.map((category) => category.id)).toEqual(['battery']);
    expect(plugin.emailTemplates?.map((template) => template.id)).toEqual([
      'battery-warning',
      'battery-critical',
      'battery-replacement',
      'battery-fault',
    ]);
    expect(plugin.storage).toBe(MATTER_STORAGE);
    expect(plugin.auditDomains).toEqual([MATTER_AUDIT_DOMAIN]);
  });

  it('wires one change bus into every service that announces changes and into the live topics', async () => {
    const { context } = fakeContext();
    // Compiling builds the providers without running their lifecycle hooks: no sidecar, no timers.
    const moduleRef = await Test.createTestingModule({ imports: [plugin.register(context)] }).compile();
    const bus = moduleRef.get(MatterChangeBus);
    const busOf = (service: object, field: string) => (service as Record<string, unknown>)[field];
    expect(busOf(moduleRef.get(MatterCommandService), 'bus')).toBe(bus);
    expect(busOf(moduleRef.get(MatterIngestionService), 'bus')).toBe(bus);
    expect(busOf(moduleRef.get(MatterFabricService), 'changes')).toBe(bus);
    expect(busOf(moduleRef.get(MatterLiveUpdatesService), 'bus')).toBe(bus);
  });

  it('declares exactly the permissions it uses, no legacy persistence entry and a frontend entry', () => {
    const pkg = read('package.json');
    const manifest = read('plugin.json');
    expect(pkg.attraccess.permissions).toEqual([
      'PLUGIN_STORAGE',
      'MANAGE_SECRETS',
      'SEND_NOTIFICATIONS',
      'READ_USERS',
      'BLE_TRANSPORT',
    ]);
    expect(manifest.permissions).toEqual([
      'PLUGIN_STORAGE',
      'MANAGE_SECRETS',
      'SEND_NOTIFICATIONS',
      'READ_USERS',
      'BLE_TRANSPORT',
    ]);
    // The host owns the tables and their migrations: no engine list, no TypeORM migrations bundle.
    expect(pkg.attraccess).not.toHaveProperty('persistence');
    expect(pkg.attraccess).not.toHaveProperty('migrations');
    expect(manifest).not.toHaveProperty('persistence');
    expect(manifest.main).not.toHaveProperty('migrations');
    expect(pkg.attraccess.frontend).toBe('frontend/remoteEntry.js');
    expect(manifest.main.frontend).toMatchObject({ entryPoint: 'remoteEntry.js' });
  });

  it('declares an audit policy whose only free text are the names a device gave, bounded', () => {
    const fields = MATTER_AUDIT_DOMAIN.actions.flatMap((action) => Object.entries(action.details ?? {}));
    const bounded = ([, field]: (typeof fields)[number]) =>
      field.type === 'boolean' ||
      field.oneOf !== undefined ||
      (field.type === 'number' && field.integer === true) ||
      (field.type === 'string' && /^\[(0-9a-f-|0-9|A-Za-z0-9_,|A-Za-z0-9_-)\]/.test(field.pattern ?? ''));
    const text = new Set(fields.filter((entry) => !bounded(entry)).map(([name]) => name));
    for (const [, field] of fields.filter(([name]) => text.has(name))) {
      expect(field.maxLength).toBeLessThanOrEqual(128);
    }
    expect([...text].sort()).toEqual([
      'alarmLabel',
      'dataOperationTypeLabel',
      'doorStateLabel',
      'lockDataTypeLabel',
      'lockOperationTypeLabel',
      'lockStateLabel',
      'nodeLabel',
      'operationErrorLabel',
      'operationSourceLabel',
      'originLabel',
      'previousLockStateLabel',
      'previousNodeLabel',
      'productName',
      'serialNumber',
      'subjectLabel',
      'uniqueId',
      'vendorName',
    ]);
  });

  it('declares only actions of features that exist, none referencing a record of the plugin', () => {
    const actions = MATTER_AUDIT_DOMAIN.actions.map((entry) => entry.action);
    expect(actions).toEqual([
      'matter.connection_saved',
      'matter.connection_removed',
      'matter.connection_reconnect_requested',
      'matter.fabric_created',
      'matter.commissioning_started',
      'matter.commissioning_failed',
      'matter.commissioning_interrupted',
      'matter.commissioning_cancelled',
      'matter.commissioning_attestation_overridden',
      'matter.node_commissioned',
      'matter.commissioning_finished',
      'matter.node_label_changed',
      'matter.node_removed_from_fabric',
      'matter.node_force_removed_from_fabric',
      'matter.node_removal_failed',
      'matter.node_shared',
      'matter.node_share_revoked',
      'matter.node_share_expired',
      'matter.lock_operated',
      'matter.lock_operation_failed',
      'matter.lock_alarm',
      'matter.door_state_changed',
      'matter.lock_user_changed',
      'matter.lock_state_changed',
      'matter.command_outcome',
      'matter.administrators_changed',
      'matter.history_gap',
      'matter.node_health_changed',
      'matter.ota_update',
    ]);
    const fields = MATTER_AUDIT_DOMAIN.actions.flatMap((action) => Object.keys(action.details ?? {}));
    expect(fields.filter((field) => /^(node|endpoint|fabric|backup)Ref$/.test(field))).toEqual([]);
    const subjects = new Set(MATTER_AUDIT_DOMAIN.actions.flatMap((entry) => entry.subjectTypes));
    expect(subjects).toEqual(
      new Set(['matter.connection', 'matter.node', 'matter.fabric', 'matter.commissioning_session']),
    );
  });
});

describe('host-version declarations', () => {
  const combination = COMPATIBILITY_TABLE[0];

  it('derive from the compatibility table in package.json and plugin.json', () => {
    expect(read('package.json').attraccess.host).toBe(combination.attraccess);
    expect(read('plugin.json').attraccessVersion).toEqual({ min: minimumAttraccessVersion(combination) });
  });

  it('use the plugin release listed in the table', () => {
    expect(combination.plugin).toBe('0.5.4-alpha.0');
    expect(read('package.json').version).toBe(combination.plugin);
    expect(read('plugin.json').version).toBe(combination.plugin);
  });
});
