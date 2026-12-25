// Persisted Shelly device registry.
//
// The `plugin_shelly_devices` table is declared in ./storage.ts; the host creates, adopts and migrates it. CRUD goes
// through the record port (`context.storage`, requires the PLUGIN_STORAGE permission declared in plugin.json).
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext, PluginStorageTablesApi, PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { parseComponents, type ShellyComponent } from '../../state/component';
import { OtherDeviceError, unknownAddress } from '../identity';
import type { AuthState } from '../types';
import { adminPasswordStateOf, type DeviceFields } from './device-fields';
import { mergeRecords } from './merge';
import { storedZigbeeLink, type ZigbeeLink } from '../../zigbee/link';
import { shellyStorage, type ShellyDevice, type ShellyDeviceRow } from './storage';

// The host hands each plugin its PluginContext under this token. Recreate it
// locally (do not import the value) so the artifact has no runtime dependency on
// the SDK: Symbol.for() resolves against the process-global registry.
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/** Fields written by a probe (on add or re-probe). */
export interface DeviceProbeFields {
  /** Who answered; left out (or null) when nobody did or the device does not say. */
  hardwareId?: string | null;
  generation: number | null;
  model: string | null;
  authState: AuthState;
  lastProbeAt: string | null;
  lastProbeError: string | null;
}

/** A device flows can name, with what it had at the last contact. */
export type IdentifiedDevice = ShellyDevice & {
  hardwareId: string;
  generation: number;
  components: ShellyComponent[];
  /** Whether it has a Zigbee radio; null until it was asked. */
  zigbeeRadio: boolean | null;
  zigbeeLink: ZigbeeLink | null;
};

/** A Shelly that answered (or was typed in) at an address. */
export type RegisterInput = {
  name: string;
  ipAddress: string;
  adminPassword?: StoredAdminPassword;
} & DeviceProbeFields;

const now = () => new Date().toISOString();

/** The encrypted admin password of a device, as stored. Server-side only. */
export interface StoredAdminPassword {
  encrypted: string;
  username: string;
}

const NO_PASSWORD: DeviceFields = { adminPasswordEncrypted: null, adminUsername: null, adminPasswordStatus: null };

/**
 * A device seen without auth (factory reset, auth switched off) has no password, so a stored one is stale: drop it.
 * Otherwise a device that turns auth on again would show "Password stored" and keep its actions while every call fails.
 */
const clearedPasswordWhenOpen = (authState: AuthState): DeviceFields => (authState === 'none' ? NO_PASSWORD : {});

/** What an answer from `ipAddress` means for the password of `row`. */
function clearedPasswordAfter(probe: DeviceProbeFields, row: ShellyDeviceRow, ipAddress: string): DeviceFields {
  // A different generation is another device: the password is not ours to send there.
  const otherDevice = row.generation !== null && probe.generation !== null && row.generation !== probe.generation;
  if (otherDevice) return NO_PASSWORD;
  // Anybody can say at a new address that they are this device and need no password.
  return row.ipAddress === ipAddress ? clearedPasswordWhenOpen(probe.authState) : {};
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
    components,
    zigbeeRadio,
    zigbeeDeviceId,
    zigbeeParts,
    /* eslint-enable @typescript-eslint/no-unused-vars */
    ...device
  } = row;
  return { ...device, adminPasswordState: adminPasswordStateOf(row) };
}

function identified(row: ShellyDeviceRow): IdentifiedDevice[] {
  const { hardwareId, generation } = row;
  if (hardwareId === null || generation === null) return [];
  return [
    {
      ...toPublicDevice(row),
      hardwareId,
      generation,
      components: parseComponents(row.components),
      zigbeeRadio: row.zigbeeRadio ?? null,
      zigbeeLink: storedZigbeeLink(row.zigbeeDeviceId, row.zigbeeParts),
    },
  ];
}

function storedPassword(password: StoredAdminPassword | undefined): DeviceFields {
  return password
    ? { adminPasswordEncrypted: password.encrypted, adminUsername: password.username, adminPasswordStatus: 'stored' }
    : {};
}

@Injectable()
export class DeviceRegistryService {
  private readonly changeListeners = new Set<(id: number) => void>();
  private tables: PluginStorageTablesApi<typeof shellyStorage.tables> | null = null;

  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  // Open the tables lazily, not in the constructor: plugin providers are instantiated during the host's DI pass,
  // before the storage is served. The first query happens on an HTTP request, well after bootstrap.
  private get devices() {
    if (this.tables === null) {
      this.tables = this.context.storage.open(shellyStorage);
    }
    return this.tables.devices;
  }

  /** Tells when a device was added, changed or removed, with the ID of its record. */
  onChange(listener: (id: number) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private changed(...ids: number[]): void {
    for (const id of ids) for (const listener of [...this.changeListeners]) listener(id);
  }

  private async listRows(): Promise<ShellyDeviceRow[]> {
    const rows = await this.devices.find({
      orderBy: [
        { field: 'createdAt', direction: 'asc' },
        { field: 'id', direction: 'asc' },
      ],
    });
    return rows as ShellyDeviceRow[];
  }

  async list(): Promise<ShellyDevice[]> {
    return (await this.listRows()).map(toPublicDevice);
  }

  /** The devices flows can name. */
  async listIdentified(): Promise<IdentifiedDevice[]> {
    return (await this.listRows()).flatMap(identified);
  }

  private findRow(id: number, scope?: PluginTransactionScope): Promise<ShellyDeviceRow | null> {
    return this.findRowBy({ id }, scope);
  }

  private async findRowBy(
    where: { id: number } | { ipAddress: string } | { hardwareId: string },
    scope?: PluginTransactionScope,
  ): Promise<ShellyDeviceRow | null> {
    return (await this.devices.findOne({ where }, { scope })) as ShellyDeviceRow | null;
  }

  async findByHardwareId(hardwareId: string): Promise<IdentifiedDevice | null> {
    const row = await this.findRowBy({ hardwareId });
    return row ? (identified(row)[0] ?? null) : null;
  }

  /** A device flows can name, by the ID of its record. */
  async findIdentified(id: number): Promise<IdentifiedDevice | null> {
    const row = await this.findRow(id);
    return row ? (identified(row)[0] ?? null) : null;
  }

  async findById(id: number): Promise<ShellyDevice | null> {
    const row = await this.findRow(id);
    return row ? toPublicDevice(row) : null;
  }

  async findByIp(ipAddress: string): Promise<ShellyDevice | null> {
    const row = await this.findRowBy({ ipAddress });
    return row ? toPublicDevice(row) : null;
  }

  /** The stored admin password of a device, or null when none is usable (missing or rejected). */
  async findAdminPassword(id: number): Promise<StoredAdminPassword | null> {
    const row = await this.findRow(id);
    if (!row?.adminPasswordEncrypted || adminPasswordStateOf(row) !== 'stored') return null;
    return { encrypted: row.adminPasswordEncrypted, username: row.adminUsername ?? 'admin' };
  }

  /**
   * Records a Shelly found or typed in at an address. One that is known by its hardware ID keeps its record and only
   * gets the new address; whatever record held the address before either is the same device or has lost it.
   */
  async register(input: RegisterInput): Promise<{ device: ShellyDevice; isNew: boolean }> {
    const { id, isNew, touched } = await this.context.persistence.transaction(async (scope) => {
      const known = input.hardwareId ? await this.findRowBy({ hardwareId: input.hardwareId }, scope) : null;
      const holder = await this.findRowBy({ ipAddress: input.ipAddress }, scope);
      const sameHolder = holder && (!holder.hardwareId || !input.hardwareId || holder.id === known?.id) ? holder : null;
      if (holder && !sameHolder) await this.loseAddress(holder, scope);
      const target = sameHolder ?? known;
      if (!target) return { id: await this.insert(input, scope), isNew: true, touched: holder ? [holder.id] : [] };
      const twin = known && known.id !== target.id ? known : null;
      const id = await this.settle(
        target,
        twin,
        input,
        { ipAddress: input.ipAddress, ...storedPassword(input.adminPassword) },
        scope,
      );
      return { id, isNew: false, touched: [holder?.id, known?.id].filter((other) => other !== undefined) };
    });
    this.changed(...new Set([id, ...touched]));
    return { device: (await this.findById(id)) as ShellyDevice, isNew };
  }

  /** Adds a record of its own, for a device nobody could identify. Throws when the address is taken. */
  async create(input: RegisterInput): Promise<ShellyDevice> {
    const id = await this.insert(input);
    this.changed(id);
    return (await this.findById(id)) as ShellyDevice;
  }

  private async insert(input: RegisterInput, scope?: PluginTransactionScope): Promise<number> {
    const at = now();
    const row = await this.devices.insert(
      {
        name: input.name,
        ipAddress: input.ipAddress,
        hardwareId: input.hardwareId ?? null,
        generation: input.generation,
        model: input.model,
        authState: input.authState,
        lastProbeAt: input.lastProbeAt,
        lastProbeError: input.lastProbeError,
        ...storedPassword(input.adminPassword),
        createdAt: at,
        updatedAt: at,
      },
      { scope },
    );
    return (row as ShellyDeviceRow).id;
  }

  private async loseAddress({ id, ipAddress }: ShellyDeviceRow, scope: PluginTransactionScope): Promise<void> {
    await this.write(
      id,
      { ipAddress: unknownAddress(id), lastProbeError: new OtherDeviceError(ipAddress).message },
      scope,
    );
  }

  private async write(id: number, fields: DeviceFields, scope?: PluginTransactionScope): Promise<void> {
    await this.devices.update({ id }, { ...fields, updatedAt: now() }, { scope });
  }

  /**
   * Writes what an answer said. Returns the record that holds the device now: another one when the answer showed that
   * two records are the same Shelly. An answer of another Shelly changes nothing about this one.
   */
  async updateProbe(id: number, patch: DeviceProbeFields): Promise<number> {
    const { kept, touched } = await this.context.persistence.transaction(async (scope) => {
      const before = await this.findRow(id, scope);
      if (!before) return { kept: id, touched: [] };
      if (patch.hardwareId && before.hardwareId && patch.hardwareId !== before.hardwareId) {
        const { message } = new OtherDeviceError(before.ipAddress);
        await this.write(id, { lastProbeAt: patch.lastProbeAt, lastProbeError: message }, scope);
        return { kept: id, touched: [id] };
      }
      const found = patch.hardwareId ? await this.findRowBy({ hardwareId: patch.hardwareId }, scope) : null;
      const twin = found && found.id !== id ? found : null;
      const kept = await this.settle(before, twin, patch, {}, scope);
      return { kept, touched: twin ? [id, twin.id] : [id] };
    });
    this.changed(...touched);
    return kept;
  }

  /** Shows a problem with a device on its record, until the next contact. */
  async noteProblem(id: number, problem: string): Promise<void> {
    await this.write(id, { lastProbeError: problem });
    this.changed(id);
  }

  /** Writes a device's answer to its record, after merging another record of the same hardware into it. */
  private async settle(
    target: ShellyDeviceRow,
    twin: ShellyDeviceRow | null,
    probe: DeviceProbeFields,
    fields: DeviceFields,
    scope: PluginTransactionScope,
  ): Promise<number> {
    const merge = twin && mergeRecords(target, twin);
    if (merge) await this.devices.delete({ id: merge.drop }, { scope });
    const id = merge?.keep ?? target.id;
    const ipAddress = fields.ipAddress ?? target.ipAddress;
    await this.write(
      id,
      {
        ...merge?.fields,
        hardwareId: probe.hardwareId ?? target.hardwareId,
        generation: probe.generation,
        model: probe.model,
        authState: probe.authState,
        lastProbeAt: probe.lastProbeAt,
        lastProbeError: probe.lastProbeError,
        ...clearedPasswordAfter(probe, merge?.passwordFrom ?? target, ipAddress),
        ...fields,
      },
      scope,
    );
    return id;
  }

  /** Remembers what the device has, for when it cannot be asked. */
  async saveComponents(id: number, components: readonly ShellyComponent[]): Promise<void> {
    await this.write(id, { components: JSON.stringify(components) });
    this.changed(id);
  }

  async saveZigbeeRadio(id: number, zigbeeRadio: boolean): Promise<void> {
    await this.write(id, { zigbeeRadio });
    this.changed(id);
  }

  /**
   * Records (or, with null, forgets) the Zigbee2MQTT device this Shelly is now. Rejects with `UNIQUE_VIOLATION` when
   * another Shelly is that device.
   */
  async saveZigbeeLink(id: number, link: ZigbeeLink | null): Promise<void> {
    await this.write(id, {
      zigbeeDeviceId: link?.deviceId ?? null,
      zigbeeParts: link && JSON.stringify(link.parts),
    });
    this.changed(id);
  }

  async updateAuthState(id: number, authState: AuthState): Promise<void> {
    await this.write(id, { authState, ...clearedPasswordWhenOpen(authState) });
    this.changed(id);
  }

  /** Stores a verified, encrypted admin password; the device is known to require it. */
  async saveAdminPassword(id: number, password: StoredAdminPassword): Promise<void> {
    await this.write(id, { authState: 'required', ...storedPassword(password) });
    this.changed(id);
  }

  /**
   * The device refused the stored password (or it cannot be decrypted): drop it until a new one is stored. Only when
   * `encrypted` is still the stored ciphertext, so a call that started before a password change cannot wipe the new one.
   */
  async markAdminPasswordRejected(id: number, encrypted: string): Promise<void> {
    await this.devices.update(
      { id, adminPasswordEncrypted: encrypted },
      { adminPasswordEncrypted: null, adminPasswordStatus: 'rejected', updatedAt: now() },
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
    await this.write(id, {
      mqttProvisionedServerId: provisioning?.mqttServerId ?? null,
      mqttProvisionedUsername: provisioning?.username ?? null,
    });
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
