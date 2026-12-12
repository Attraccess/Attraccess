// Persisted Shelly device registry.
//
// The `plugin_shelly_devices` table is declared in ./storage.ts; the host creates, adopts and migrates it. CRUD goes
// through the record port (`context.storage`, requires the PLUGIN_STORAGE permission declared in plugin.json).
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext, PluginStorageTablesApi } from '@attraccess/plugins-backend-sdk';
import { shellyStorage, type AdminPasswordState, type ShellyDevice, type ShellyDeviceRow } from './storage';
import type { AuthState } from '../types';

// The host hands each plugin its PluginContext under this token. Recreate it
// locally (do not import the value) so the artifact has no runtime dependency on
// the SDK: Symbol.for() resolves against the process-global registry.
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/** Fields written by a probe (on add or re-probe). */
export interface DeviceProbeFields {
  generation: number | null;
  model: string | null;
  authState: AuthState;
  lastProbeAt: string | null;
  lastProbeError: string | null;
}

/** The encrypted admin password of a device, as stored. Server-side only. */
export interface StoredAdminPassword {
  encrypted: string;
  username: string;
}

/**
 * A device seen without auth (factory reset, auth switched off) has no password, so a stored one is stale: drop it.
 * Otherwise a device that turns auth on again would show "Password stored" and keep its actions while every call fails.
 */
function clearedPasswordWhenOpen(
  authState: AuthState,
): Partial<Pick<ShellyDeviceRow, 'adminPasswordEncrypted' | 'adminUsername' | 'adminPasswordStatus'>> {
  return authState === 'none' ? { adminPasswordEncrypted: null, adminUsername: null, adminPasswordStatus: null } : {};
}

/** The state the API reports: only a stored, not rejected ciphertext counts as `stored`. */
export function adminPasswordStateOf(row: ShellyDeviceRow): AdminPasswordState {
  if (row.adminPasswordStatus === 'rejected') return 'rejected';
  return row.adminPasswordEncrypted && row.adminPasswordStatus === 'stored' ? 'stored' : 'missing';
}

/** The broker user Attraccess created for a device (storage v3). Non-secret; the password is never stored. */
export interface MqttProvisioning {
  mqttServerId: number;
  username: string;
}

/** Strips the credential and MQTT provisioning columns from a row and adds the derived password state. */
export function toPublicDevice(row: ShellyDeviceRow): ShellyDevice {
  const {
    /* eslint-disable @typescript-eslint/no-unused-vars */
    adminPasswordEncrypted,
    adminUsername,
    adminPasswordStatus,
    mqttProvisionedServerId,
    mqttProvisionedUsername,
    /* eslint-enable @typescript-eslint/no-unused-vars */
    ...device
  } = row;
  return { ...device, adminPasswordState: adminPasswordStateOf(row) };
}

@Injectable()
export class DeviceRegistryService {
  private tables: PluginStorageTablesApi<typeof shellyStorage.tables> | null = null;
  private readonly changeListeners = new Set<(id: number) => void>();

  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  // Open the tables lazily, not in the constructor: plugin providers are instantiated during the host's DI pass,
  // before the storage is served. The first query happens on an HTTP request, well after bootstrap.
  private get devices() {
    if (this.tables === null) {
      this.tables = this.context.storage.open(shellyStorage);
    }
    return this.tables.devices;
  }

  /** Called after a device was deleted, or how to reach it or its password may have changed. Returns how to stop. */
  onChange(listener: (id: number) => void): () => void {
    this.changeListeners.add(listener);
    return () => void this.changeListeners.delete(listener);
  }

  private changed(id: number): void {
    for (const listener of this.changeListeners) listener(id);
  }

  async list(): Promise<ShellyDevice[]> {
    const rows = await this.devices.find({
      orderBy: [
        { field: 'createdAt', direction: 'asc' },
        { field: 'id', direction: 'asc' },
      ],
    });
    return (rows as ShellyDeviceRow[]).map(toPublicDevice);
  }

  private async findRow(id: number): Promise<ShellyDeviceRow | null> {
    return (await this.devices.findOne({ where: { id } })) as ShellyDeviceRow | null;
  }

  async findById(id: number): Promise<ShellyDevice | null> {
    const row = await this.findRow(id);
    return row ? toPublicDevice(row) : null;
  }

  async findByIp(ipAddress: string): Promise<ShellyDevice | null> {
    const row = (await this.devices.findOne({ where: { ipAddress } })) as ShellyDeviceRow | null;
    return row ? toPublicDevice(row) : null;
  }

  /** The stored admin password of a device, or null when none is usable (missing or rejected). */
  async findAdminPassword(id: number): Promise<StoredAdminPassword | null> {
    const row = await this.findRow(id);
    if (!row?.adminPasswordEncrypted || adminPasswordStateOf(row) !== 'stored') return null;
    return { encrypted: row.adminPasswordEncrypted, username: row.adminUsername ?? 'admin' };
  }

  async create(
    input: { name: string; ipAddress: string; adminPassword?: StoredAdminPassword } & DeviceProbeFields,
  ): Promise<ShellyDevice> {
    const now = new Date().toISOString();
    const row = await this.devices.insert({
      name: input.name,
      ipAddress: input.ipAddress,
      generation: input.generation,
      model: input.model,
      authState: input.authState,
      lastProbeAt: input.lastProbeAt,
      lastProbeError: input.lastProbeError,
      adminPasswordEncrypted: input.adminPassword?.encrypted ?? null,
      adminUsername: input.adminPassword?.username ?? null,
      adminPasswordStatus: input.adminPassword ? 'stored' : null,
      createdAt: now,
      updatedAt: now,
    });
    return toPublicDevice(row as ShellyDeviceRow);
  }

  async updateProbe(id: number, patch: DeviceProbeFields): Promise<void> {
    // A different generation on the same address is another device: its password is not ours to send there.
    const before = await this.findRow(id);
    const otherDevice =
      before?.generation != null && patch.generation != null && before.generation !== patch.generation;
    await this.devices.update(
      { id },
      {
        generation: patch.generation,
        model: patch.model,
        authState: patch.authState,
        lastProbeAt: patch.lastProbeAt,
        lastProbeError: patch.lastProbeError,
        ...clearedPasswordWhenOpen(otherDevice ? 'none' : patch.authState),
        updatedAt: new Date().toISOString(),
      },
    );
    this.changed(id);
  }

  async updateAuthState(id: number, authState: AuthState): Promise<void> {
    await this.devices.update(
      { id },
      { authState, ...clearedPasswordWhenOpen(authState), updatedAt: new Date().toISOString() },
    );
    this.changed(id);
  }

  /** Stores a verified, encrypted admin password; the device is known to require it. */
  async saveAdminPassword(id: number, password: StoredAdminPassword): Promise<void> {
    await this.devices.update(
      { id },
      {
        authState: 'required',
        adminPasswordEncrypted: password.encrypted,
        adminUsername: password.username,
        adminPasswordStatus: 'stored',
        updatedAt: new Date().toISOString(),
      },
    );
    this.changed(id);
  }

  /**
   * The device refused the stored password (or it cannot be decrypted): drop it until a new one is stored. Only when
   * `encrypted` is still the stored ciphertext, so a call that started before a password change cannot wipe the new one.
   */
  async markAdminPasswordRejected(id: number, encrypted: string): Promise<void> {
    await this.devices.update(
      { id, adminPasswordEncrypted: encrypted },
      { adminPasswordEncrypted: null, adminPasswordStatus: 'rejected', updatedAt: new Date().toISOString() },
    );
    this.changed(id);
  }

  /** The broker user Attraccess created for the device, or null when it uses none. */
  async findMqttProvisioning(id: number): Promise<MqttProvisioning | null> {
    const row = await this.findRow(id);
    if (row?.mqttProvisionedServerId == null || !row.mqttProvisionedUsername) return null;
    return { mqttServerId: row.mqttProvisionedServerId, username: row.mqttProvisionedUsername };
  }

  /** Records (or, with null, forgets) the broker user Attraccess created for the device. */
  async saveMqttProvisioning(id: number, provisioning: MqttProvisioning | null): Promise<void> {
    await this.devices.update(
      { id },
      {
        mqttProvisionedServerId: provisioning?.mqttServerId ?? null,
        mqttProvisionedUsername: provisioning?.username ?? null,
        updatedAt: new Date().toISOString(),
      },
    );
  }

  /**
   * Whether another device record holds the same broker user, e.g. the same Shelly added again under a new IP: that
   * user is still in use and must not be removed on behalf of this record.
   */
  async isMqttProvisioningHeldElsewhere(id: number, provisioning: MqttProvisioning): Promise<boolean> {
    const rows = (await this.devices.find({
      where: {
        mqttProvisionedServerId: provisioning.mqttServerId,
        mqttProvisionedUsername: provisioning.username,
      },
    })) as ShellyDeviceRow[];
    return rows.some((row) => row.id !== id);
  }

  async delete(id: number): Promise<void> {
    await this.devices.delete({ id });
    this.changed(id);
  }
}
