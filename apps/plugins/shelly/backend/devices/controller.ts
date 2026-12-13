import { Auth, PluginStorageUniqueViolation, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
} from '@nestjs/common';
import { DeviceRegistryService } from './registry/service';
import type { DiscoveryResult } from './discovery/service';
import { DiscoveryService } from './discovery/service';
import { InvalidCidrError } from './discovery/network-scan';
import { validateShellyAddress } from '../communication/address';
import type { ShellyDeviceInfo } from '../communication/device-api.service';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import type { ShellyDevice } from './registry/storage';
import type { FirmwareStage, FirmwareStatus } from '../firmware/service.service';
import { ShellyFirmwareService } from '../firmware/service.service';
import { AddressClaims } from './discovery/address-claims';
import { ShellyProbeService } from './discovery/probe.service';
import type { ProbeResult } from './types';
import { DeviceCredentialsService } from './credentials/service';
import type { StoredAdminPassword } from './registry/service';
import { toDeviceCommunicationException } from './device-errors';
import { MAX_PASSWORD_LENGTH } from './limits';
import type { DeviceCredentials } from '../communication/http-client';
import type { DeviceTarget } from './credentials/service';
import {
  ShellyMqttService,
  type MqttConfigureResponse,
  type MqttProvisioningAvailability,
  type MqttStateResponse,
} from './mqtt/service';
import type { MqttConfigBody } from './mqtt/validation';
import type { MqttProvisioning, RegisterInput } from './registry/service';
import { OtherDeviceError } from './identity';

export interface AddDeviceBody {
  ipAddress?: string;
  name?: string;
  /** Optional admin password of a protected device; verified against the device before it is stored. */
  adminPassword?: string;
}

/** Body of the store-password endpoint. */
export interface StoreCredentialsBody {
  password?: string;
}

export interface DiscoverBody {
  /** Subnet to scan, e.g. `192.168.1.0/24`. Omitted: the host's own networks. */
  cidr?: string;
}

/** One row of the firmware overview: either a status or the reason it failed. */
export interface FirmwareOverviewEntry {
  deviceId: number;
  status: FirmwareStatus | null;
  error: string | null;
}

export interface FirmwareUpdateBody {
  stage?: FirmwareStage;
}

export interface ProbeOutcome {
  result: ProbeResult | null;
  error: string | null;
  at: string;
}

export interface SetAuthBody {
  password?: string;
}

/**
 * A non-empty password from a request body, or a 400. A new password is trimmed (as the admin password drawer does);
 * a device's existing password is used exactly as typed, since the device compares it character by character.
 */
function requirePassword(value: unknown, field: string, { trim }: { trim: boolean }): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException(`${field} is required`);
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    throw new BadRequestException(`${field} must be at most ${MAX_PASSWORD_LENGTH} characters`);
  }
  return trim ? value.trim() : value;
}

const addressTaken = (ipAddress: string): ConflictException =>
  new ConflictException(`a device with IP ${ipAddress} already exists`);

@Auth('resources.update')
@Controller('shelly')
export class ShellyController {
  protected async tryProbe(ipAddress: string): Promise<ProbeOutcome> {
    const at = new Date().toISOString();
    try {
      return { result: await this.probe.probe(ipAddress), error: null, at };
    } catch (err) {
      return { result: null, error: err instanceof Error ? err.message : String(err), at };
    }
  }

  protected async requireDeviceWithGeneration(id: number): Promise<ShellyDevice & { generation: number }> {
    const device = await this.registry.findById(id);
    if (!device) {
      throw new NotFoundException(`device ${id} not found`);
    }
    if (device.generation !== null) {
      return device as ShellyDevice & { generation: number };
    }

    const probed = await this.tryProbe(device.ipAddress);
    if (!probed.result) {
      throw new BadRequestException(`device generation is unknown; probe failed: ${probed.error}`);
    }
    const updated = await this.recordProbe(device, probed.result, probed.at);
    if (!updated.generation) {
      throw new NotFoundException(`device ${id} not found`);
    }
    return updated as ShellyDevice & { generation: number };
  }

  /**
   * Writes what the device said about itself and returns its record, which may be an older one of the same device. That
   * one takes the address along, so a device that still answers elsewhere must not be merged (see `AddressClaims`).
   */
  protected async recordProbe(device: ShellyDevice, result: ProbeResult, at: string): Promise<ShellyDevice> {
    const { ipAddress } = device;
    const known = device.hardwareId === null ? await this.claims.contradicts({ ipAddress, result }) : null;
    if (known) throw new ConflictException(await this.claims.report(known, ipAddress, device));
    const { hardwareId, generation, model, authState } = result;
    const kept = await this.registry.updateProbe(device.id, {
      hardwareId,
      generation,
      model,
      authState,
      lastProbeAt: at,
      lastProbeError: null,
    });
    return this.requireDevice(kept);
  }

  /** A device call with the stored credentials; a failure becomes the matching HTTP error (409, 502). */
  protected async callDevice<T>(
    device: ShellyDevice & { generation: number },
    call: (target: DeviceTarget & DeviceCredentials) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.credentials.callDevice(device, call);
    } catch (err) {
      throw toDeviceCommunicationException(err);
    }
  }

  protected async requireDevice(id: number): Promise<ShellyDevice> {
    const device = await this.registry.findById(id);
    if (!device) {
      throw new NotFoundException(`device ${id} not found`);
    }
    return device;
  }

  /**
   * Checks the password given when adding a device. Only a protected device needs one; given for an unreachable
   * device it cannot be checked, so the add is refused instead of silently dropping it.
   */
  protected async verifyNewDevicePassword(
    ipAddress: string,
    probed: ProbeOutcome,
    password: string,
  ): Promise<StoredAdminPassword | 'not-required' | null> {
    if (!probed.result) {
      throw toDeviceCommunicationException(
        new Error(`the admin password cannot be checked, the device did not answer: ${probed.error}`),
      );
    }
    if (probed.result.authState !== 'required') return null;
    return this.credentials.verify({ ipAddress, generation: probed.result.generation }, password);
  }

  /**
   * Removes the device, and (best effort) the broker user Attraccess created for it. `revokeFailed` names a broker
   * user that could not be removed, so the admin can remove it by hand.
   */
  @Delete('devices/:id')
  async remove(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ deleted: boolean; revokeFailed: MqttProvisioning | null }> {
    await this.requireDevice(id);
    const revokeFailed = await this.mqtt.revokeForDevice(id);
    await this.registry.delete(id);
    return { deleted: true, revokeFailed };
  }

  @Get('devices/:id/mqtt')
  async mqttState(@Param('id', ParseIntPipe) id: number): Promise<MqttStateResponse> {
    return this.mqtt.getState(await this.requireDeviceWithGeneration(id));
  }

  @Put('devices/:id/mqtt')
  @NotAnMcpTool('Credential flow: sets the device MQTT broker credentials')
  async configureMqtt(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: MqttConfigBody,
  ): Promise<MqttConfigureResponse> {
    return this.mqtt.configure(await this.requireDeviceWithGeneration(id), body);
  }

  @Get('mqtt/servers/:serverId/provisioning')
  mqttProvisioning(@Param('serverId', ParseIntPipe) serverId: number): Promise<MqttProvisioningAvailability> {
    return this.mqtt.provisioningAvailability(serverId);
  }

  @Post('devices/:id/auth')
  @NotAnMcpTool('Credential flow: sets the device password')
  async setAuth(@Param('id', ParseIntPipe) id: number, @Body() body: SetAuthBody): Promise<ShellyDevice> {
    const password = requirePassword(body?.password, 'password', { trim: true });
    const device = await this.requireDeviceWithGeneration(id);
    // Encrypted before the device changes, so a host that cannot encrypt never leaves a password nobody knows.
    const encrypted = this.credentials.encrypt(password);
    await this.callDevice(device, (current) => this.deviceApi.setAdminPassword({ ...current, password }));
    // Not `id`: finding out the generation may have merged that record into another one.
    await this.credentials.store(device.id, encrypted);
    return this.requireDevice(device.id);
  }

  @Post('devices/:id/credentials')
  @NotAnMcpTool('Credential flow: stores the device admin password')
  async storeCredentials(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: StoreCredentialsBody,
  ): Promise<ShellyDevice> {
    const password = requirePassword(body?.password, 'password', { trim: false });
    const device = await this.requireDevice(id);
    // Re-probe first: a device reset in the meantime has no auth any more and needs no password.
    const probed = await this.tryProbe(device.ipAddress);
    if (!probed.result) {
      throw toDeviceCommunicationException(new Error(probed.error ?? 'device unreachable'));
    }
    if (device.hardwareId && probed.result.hardwareId !== device.hardwareId) {
      throw new ConflictException(new OtherDeviceError(device.ipAddress).message);
    }
    const known = await this.recordProbe(device, probed.result, probed.at);
    if (probed.result.authState === 'required') {
      const verified = await this.credentials.verify(
        { ipAddress: device.ipAddress, generation: probed.result.generation },
        password,
      );
      if (verified === 'not-required') {
        await this.registry.updateAuthState(known.id, 'none');
      } else {
        await this.credentials.store(known.id, verified);
      }
    }
    return this.requireDevice(known.id);
  }

  // POST for compatibility with earlier clients; it takes no body any more.
  @Post('devices/:id/info')
  async info(@Param('id', ParseIntPipe) id: number): Promise<ShellyDeviceInfo> {
    const device = await this.requireDeviceWithGeneration(id);
    const { authChallenged, ...info } = await this.callDevice(device, (target) => this.deviceApi.getDeviceInfo(target));
    if (device.authState === 'required' && authChallenged === false) {
      // Auth was turned off outside Attraccess: the protected read went through without a challenge.
      await this.registry.updateAuthState(device.id, 'none');
    }
    return info;
  }

  @Post('devices/:id/probe')
  async reprobe(@Param('id', ParseIntPipe) id: number): Promise<ShellyDevice> {
    const device = await this.requireDevice(id);
    const probed = await this.tryProbe(device.ipAddress);
    if (probed.result) return this.recordProbe(device, probed.result, probed.at);
    // On a failed re-probe keep the previously-known values rather than
    // wiping them; only the error + timestamp are refreshed.
    const { generation, model, authState } = device;
    await this.registry.updateProbe(id, {
      generation,
      model,
      authState,
      lastProbeAt: probed.at,
      lastProbeError: probed.error,
    });
    return this.requireDevice(id);
  }

  @Post('devices/:id/firmware/update')
  @NotAnMcpTool('Firmware lifecycle: updates device firmware')
  async startFirmwareUpdate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: FirmwareUpdateBody,
  ): Promise<{ started: true; stage: FirmwareStage }> {
    const stage = body?.stage ?? 'stable';
    if (stage !== 'stable' && stage !== 'beta') {
      throw new BadRequestException(`stage must be "stable" or "beta"`);
    }
    const device = await this.requireDeviceWithGeneration(id);
    await this.callDevice(device, (target) => this.firmware.startUpdate(target, stage));
    return { started: true, stage };
  }

  @Get('devices/:id/firmware')
  async firmwareStatus(@Param('id', ParseIntPipe) id: number): Promise<FirmwareStatus> {
    const device = await this.requireDeviceWithGeneration(id);
    return this.callDevice(device, (target) => this.firmware.getStatus(target));
  }

  @Get('devices/firmware')
  async firmwareOverview(): Promise<FirmwareOverviewEntry[]> {
    const devices = await this.registry.list();
    return Promise.all(
      devices.map(async (device): Promise<FirmwareOverviewEntry> => {
        const generation = device.generation;
        if (generation === null) {
          return { deviceId: device.id, status: null, error: 'device generation is unknown; probe it first' };
        }
        try {
          const status = await this.credentials.callDevice({ ...device, generation }, (target) =>
            this.firmware.getStatus(target),
          );
          return { deviceId: device.id, status, error: null };
        } catch (err) {
          return { deviceId: device.id, status: null, error: err instanceof Error ? err.message : String(err) };
        }
      }),
    );
  }

  @Post('devices')
  @NotAnMcpTool('Network probe: the server connects to a caller-chosen IP address')
  async add(@Body() body: AddDeviceBody): Promise<ShellyDevice> {
    if (body?.ipAddress !== undefined && typeof body.ipAddress !== 'string') {
      throw new BadRequestException('ipAddress must be a string');
    }
    const ipAddress = (body?.ipAddress ?? '').trim();
    if (!ipAddress) {
      throw new BadRequestException('ipAddress is required');
    }
    validateShellyAddress(ipAddress);
    const holder = await this.registry.findByIp(ipAddress);
    if (holder?.hardwareId) throw addressTaken(ipAddress);
    const name = (body?.name ?? '').trim() || ipAddress;
    const adminPassword =
      body?.adminPassword === undefined ? '' : requirePassword(body.adminPassword, 'adminPassword', { trim: false });

    // Probe is best-effort: a device that is offline at add time is still
    // persisted (with the probe error recorded) so the operator can re-probe
    // it later instead of losing the entry.
    const probed = await this.tryProbe(ipAddress);
    // A record nobody could identify gives way only to a known device that is added at its new address.
    if (holder && !(probed.result?.hardwareId && (await this.registry.findByHardwareId(probed.result.hardwareId)))) {
      throw addressTaken(ipAddress);
    }
    const verified = adminPassword ? await this.verifyNewDevicePassword(ipAddress, probed, adminPassword) : null;
    try {
      // A device that is known already, reached at another address before, keeps its record and gets this address.
      const add = probed.result?.hardwareId
        ? async (input: RegisterInput) => (await this.registry.register(input)).device
        : (input: RegisterInput) => this.registry.create(input);
      return await add({
        name,
        ipAddress,
        hardwareId: probed.result?.hardwareId ?? null,
        generation: probed.result?.generation ?? null,
        model: probed.result?.model ?? null,
        authState: verified === 'not-required' ? 'none' : (probed.result?.authState ?? 'unknown'),
        lastProbeAt: probed.at,
        lastProbeError: probed.error,
        adminPassword: verified === 'not-required' || verified === null ? undefined : verified,
      });
    } catch (error) {
      // A concurrent add of the same address passed the check above and lost the unique key.
      if (error instanceof PluginStorageUniqueViolation) {
        throw addressTaken(ipAddress);
      }
      throw error;
    }
  }

  @Get('devices')
  list(): Promise<ShellyDevice[]> {
    return this.registry.list();
  }

  @Post('discovery')
  @NotAnMcpTool('Network scan: the server probes every address of a caller-chosen range')
  async discover(@Body() body: DiscoverBody): Promise<DiscoveryResult> {
    const cidr = (body?.cidr ?? '').trim() || undefined;
    try {
      return await this.discovery.discover(cidr);
    } catch (err) {
      // Only a bad CIDR is operator error; anything else is a real failure and
      // should not be dressed up as a 400.
      if (err instanceof InvalidCidrError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }

  constructor(
    @Inject(DeviceRegistryService) protected readonly registry: DeviceRegistryService,
    @Inject(ShellyProbeService) protected readonly probe: ShellyProbeService,
    @Inject(DiscoveryService) protected readonly discovery: DiscoveryService,
    @Inject(ShellyDeviceApiService) protected readonly deviceApi: ShellyDeviceApiService,
    @Inject(ShellyFirmwareService) protected readonly firmware: ShellyFirmwareService,
    @Inject(DeviceCredentialsService) protected readonly credentials: DeviceCredentialsService,
    @Inject(ShellyMqttService) protected readonly mqtt: ShellyMqttService,
    @Inject(AddressClaims) protected readonly claims: AddressClaims,
  ) {}
}
