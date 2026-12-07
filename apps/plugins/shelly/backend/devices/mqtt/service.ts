// MQTT configuration of a WiFi Shelly (ATT-499): read the device's broker settings, push new ones, and create, rotate
// and revoke the device's own broker user through the host's broker credential provisioning (ACCESS_MQTT_SERVERS).
//
// Only the broker username and server id of a user Attraccess created are stored (to rotate and revoke it). The
// generated password goes to the device and nowhere else; the broker address lives on the device.
import { BadGatewayException, ConflictException, HttpException, Inject, Injectable } from '@nestjs/common';
import type { MqttCredentialRequest, MqttTopicPolicy, PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  ShellyMqttApiService,
  type DeviceMqttConfigInput,
  type DeviceMqttState,
  type MqttTls,
} from '../../communication/mqtt-api.service';
import type { DeviceCredentials } from '../../communication/http-client';
import { DeviceCredentialsService, type DeviceTarget } from '../credentials/service';
import { toDeviceCommunicationException } from '../device-errors';
import { DeviceRegistryService, type MqttProvisioning } from '../registry/service';
import type { ShellyDevice } from '../registry/storage';
import { validateMqttConfig, type MqttConfigBody, type MqttConfigRequest } from './validation';

// The host hands each plugin its PluginContext under this token; recreated locally (see plugin.ts).
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/** RabbitMQ-style default vhost, as WAGO uses it. */
const VHOST = '/';

export const ZIGBEE_MODE_MESSAGE = 'device is in Zigbee mode; it is reached through Zigbee2MQTT, not device-side MQTT';

/** GET devices/:id/mqtt. Never carries a password. */
export interface MqttStateResponse {
  generation: number;
  zigbeeMode: boolean;
  enabled: boolean;
  host: string;
  port: number;
  tls: MqttTls;
  username: string | null;
  clientId: string | null;
  topicPrefix: string | null;
  connected: boolean;
  /** The broker user Attraccess created for this device, or null. */
  provisioned: MqttProvisioning | null;
  /** The broker username automatic credentials use for this device (`shelly-<device id>`), or null when unknown. */
  provisioningUsername: string | null;
}

/** PUT devices/:id/mqtt: the new state, plus a broker user that could not be removed and has to go by hand. */
export interface MqttConfigureResponse extends MqttStateResponse {
  revokeFailed: MqttProvisioning | null;
}

export interface MqttProvisioningAvailability {
  available: boolean;
  providerName: string | null;
}

type DeviceWithGeneration = ShellyDevice & { generation: number };

/** The broker user of a device: `shelly-<device id>`, lowercased, so it survives an IP change. */
export function provisionedUsername(deviceId: string): string {
  return `shelly-${deviceId}`.toLowerCase();
}

/**
 * What the device's broker user may do. Gen1 topics are fixed (`shellies/<id>/…`, announce and the broadcast command
 * topic); Gen2+ uses its topic prefix, and gets RPC requests on `<client id>/rpc` when that differs from the prefix.
 */
export function mqttTopicPolicy(generation: number, clientId: string, topicPrefix: string): MqttTopicPolicy {
  if (generation === 1) {
    return {
      publish: [`shellies/${clientId}/#`, 'shellies/announce'],
      subscribe: [`shellies/${clientId}/#`, 'shellies/command'],
    };
  }
  return {
    publish: [`${topicPrefix}/#`],
    subscribe: [`${topicPrefix}/#`, ...(clientId !== topicPrefix ? [`${clientId}/rpc`] : [])],
  };
}

function sameIdentity(a: MqttProvisioning | null, b: MqttProvisioning | null): boolean {
  return !!a && !!b && a.mqttServerId === b.mqttServerId && a.username === b.username;
}

/** Credentials and broker identity to push: from the request (manual) or freshly created on the broker. */
interface PlannedCredentials {
  username: string | null;
  password?: string;
  /** The broker user the device will use, when Attraccess created it. */
  provisioning: MqttProvisioning | null;
  /** A user created by this request (not rotated), to be removed again if the push fails. */
  created: boolean;
  /** The previous broker user was already removed, before the new one was created (server switch). */
  previousRemoved: boolean;
  /** That previous user, when removing it failed. */
  revokeFailed: MqttProvisioning | null;
}

/** The device's settings after a push, built field by field so nothing from the input (its password) leaks in. */
function appliedState(
  before: DeviceMqttState,
  request: MqttConfigRequest,
  input: DeviceMqttConfigInput,
): DeviceMqttState {
  if (!request.enabled) return { ...before, enabled: false, connected: false };
  return {
    ...before,
    enabled: true,
    host: input.host,
    port: input.port,
    tls: input.tls,
    username: input.username,
    clientId: request.clientId ?? before.clientId,
    topicPrefix: request.topicPrefix ?? before.topicPrefix,
    connected: false,
  };
}

@Injectable()
export class ShellyMqttService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellyMqttApiService) private readonly mqttApi: ShellyMqttApiService,
  ) {}

  private callDevice<T>(device: DeviceWithGeneration, call: (target: DeviceTarget & DeviceCredentials) => Promise<T>) {
    return this.credentials.callDevice(device, call).catch((err: unknown) => {
      throw toDeviceCommunicationException(err);
    });
  }

  /** The device's MQTT settings; a device in Zigbee mode is not asked for them (they do not apply). */
  private async readDevice(device: DeviceWithGeneration): Promise<{ state: DeviceMqttState; zigbeeMode: boolean }> {
    return this.callDevice(device, async (target) => {
      if (await this.mqttApi.getZigbeeMode(target)) {
        const state: DeviceMqttState = {
          enabled: false,
          host: '',
          port: 1883,
          tls: 'off',
          username: null,
          clientId: null,
          topicPrefix: null,
          connected: false,
          deviceId: null,
        };
        return { state, zigbeeMode: true };
      }
      return { state: await this.mqttApi.getMqttState(target), zigbeeMode: false };
    });
  }

  private toResponse(
    device: DeviceWithGeneration,
    { state, zigbeeMode }: { state: DeviceMqttState; zigbeeMode: boolean },
    provisioned: MqttProvisioning | null,
  ): MqttStateResponse {
    const { deviceId, ...visible } = state;
    return {
      generation: device.generation,
      zigbeeMode,
      ...visible,
      provisioned,
      provisioningUsername: deviceId ? provisionedUsername(deviceId) : null,
    };
  }

  async getState(device: DeviceWithGeneration): Promise<MqttStateResponse> {
    const read = await this.readDevice(device);
    return this.toResponse(device, read, await this.registry.findMqttProvisioning(device.id));
  }

  /** Whether the server has exactly one broker credential provider; none or several (ambiguous) is unavailable. */
  async provisioningAvailability(mqttServerId: number): Promise<MqttProvisioningAvailability> {
    const providers = await this.context.getMqttCredentialProvisioning().availableProviders(mqttServerId);
    return providers.length === 1
      ? { available: true, providerName: providers[0].displayName }
      : { available: false, providerName: null };
  }

  /**
   * Validates, creates or rotates the broker user when asked to, pushes the settings (the device restarts), records
   * the broker user, and removes one the device no longer uses. Returns the new state.
   */
  async configure(device: DeviceWithGeneration, body: MqttConfigBody | undefined): Promise<MqttConfigureResponse> {
    const read = await this.readDevice(device);
    if (read.zigbeeMode) throw new ConflictException(ZIGBEE_MODE_MESSAGE);
    const request = validateMqttConfig(body, read.state, device.generation);
    const previous = await this.registry.findMqttProvisioning(device.id);
    const planned = await this.planCredentials(device, read.state, request, previous);

    const input: DeviceMqttConfigInput = {
      enabled: request.enabled,
      host: request.host,
      port: request.port,
      tls: request.tls,
      username: planned.username,
      password: planned.password,
      clientId: request.clientId,
      topicPrefix: request.topicPrefix,
    };
    let rebooted: boolean;
    try {
      ({ rebooted } = await this.callDevice(device, (target) => this.mqttApi.setMqttConfig(target, input)));
    } catch (err) {
      throw await this.pushFailed(err, planned, device.id);
    }

    await this.registry.saveMqttProvisioning(device.id, planned.provisioning);
    const revokeFailed = planned.previousRemoved
      ? planned.revokeFailed
      : previous && !sameIdentity(previous, planned.provisioning)
        ? await this.tryRevoke(previous)
        : null;

    // A restarting device does not answer for a while: report what was applied (not yet connected) and let the
    // client poll. Without a restart the device is asked again.
    const state = rebooted
      ? this.toResponse(
          device,
          { state: appliedState(read.state, request, input), zigbeeMode: false },
          planned.provisioning,
        )
      : await this.getState(device);
    return { ...state, revokeFailed };
  }

  private async planCredentials(
    device: DeviceWithGeneration,
    state: DeviceMqttState,
    request: MqttConfigRequest,
    previous: MqttProvisioning | null,
  ): Promise<PlannedCredentials> {
    const { credentials } = request;
    if (credentials.mode === 'manual' || !request.enabled) {
      return {
        username: credentials.mode === 'manual' ? credentials.username : null,
        password: credentials.mode === 'manual' ? credentials.password : undefined,
        provisioning: null,
        created: false,
        previousRemoved: false,
        revokeFailed: null,
      };
    }

    if (!state.deviceId) throw new BadGatewayException('the device did not report its id');
    const username = provisionedUsername(state.deviceId);
    const clientId = request.clientId ?? state.clientId ?? state.deviceId;
    const topicPrefix = request.topicPrefix ?? state.topicPrefix ?? state.deviceId;
    const brokerRequest: MqttCredentialRequest = {
      mqttServerId: credentials.mqttServerId,
      identity: username,
      username,
      vhost: VHOST,
      topicPolicy: mqttTopicPolicy(device.generation, clientId, topicPrefix),
    };
    if (!(await this.provisioningAvailability(credentials.mqttServerId)).available) {
      throw new ConflictException(
        'The selected MQTT server has no automatic broker user provisioning. Use manual credentials.',
      );
    }
    const rotate = sameIdentity(previous, { mqttServerId: credentials.mqttServerId, username });
    // The device's broker username is the same on every server, and two Attraccess MQTT servers can be one broker
    // under two addresses (e.g. 127.0.0.1 and the LAN IP). Removing the old user after creating the new one would then
    // remove the new one, so on a server switch the old user goes first.
    const replaced = previous && !rotate && previous.username === username ? previous : null;
    const revokeFailed = replaced ? await this.tryRevoke(replaced) : null;
    if (replaced && !revokeFailed) await this.registry.saveMqttProvisioning(device.id, null);
    const provisioning = this.context.getMqttCredentialProvisioning();
    const result = rotate ? await provisioning.rotate(brokerRequest) : await provisioning.provision(brokerRequest);
    if (!('password' in result)) {
      // No provider answered after all: nothing was created, so nothing is pushed either.
      throw new ConflictException(
        'The selected MQTT server has no automatic broker user provisioning. Use manual credentials.',
      );
    }
    return {
      username: result.username,
      password: result.password,
      provisioning: { mqttServerId: credentials.mqttServerId, username: result.username },
      created: !rotate,
      previousRemoved: !!replaced,
      revokeFailed,
    };
  }

  /** The error for a failed push, after removing a broker user this request created for it. */
  private async pushFailed(err: unknown, planned: PlannedCredentials, deviceId: number): Promise<HttpException> {
    if (!planned.provisioning) return toDeviceCommunicationException(err);
    if (planned.created) {
      const failed = await this.tryRevoke(planned.provisioning);
      const reason = err instanceof Error ? err.message : String(err);
      if (failed) {
        // Keep it on record, so a later save or delete removes it.
        if (planned.previousRemoved) await this.registry.saveMqttProvisioning(deviceId, failed);
        return new BadGatewayException(
          `${reason} The broker user "${failed.username}" created for the device could not be removed; remove it by hand.`,
        );
      }
      return planned.previousRemoved
        ? new BadGatewayException(
            `${reason} The device's previous broker user was already removed, so the device cannot connect until this is saved again. Save again to retry.`,
          )
        : toDeviceCommunicationException(err);
    }
    // A rotation already replaced the password on the broker; the device still has the old one.
    const reason = err instanceof Error ? err.message : String(err);
    return new BadGatewayException(
      `${reason} The broker user's password was already replaced, so the device cannot connect until this is saved again. Save again to retry.`,
    );
  }

  /** Removes a broker user, best effort. Returns it when that failed, so the admin can remove it by hand. */
  private async tryRevoke(provisioning: MqttProvisioning): Promise<MqttProvisioning | null> {
    try {
      const manual = await this.context.getMqttCredentialProvisioning().revoke({
        mqttServerId: provisioning.mqttServerId,
        identity: provisioning.username,
        username: provisioning.username,
        vhost: VHOST,
      });
      if (!manual) return null;
      this.context.logger.warn(`No broker provider removed MQTT user ${provisioning.username}; remove it by hand.`);
    } catch (err) {
      this.context.logger.warn(
        `Could not remove MQTT user ${provisioning.username}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return provisioning;
  }

  /** On device removal: removes the broker user Attraccess created for it. Returns it when that failed. */
  async revokeForDevice(deviceId: number): Promise<MqttProvisioning | null> {
    const provisioning = await this.registry.findMqttProvisioning(deviceId);
    return provisioning ? this.tryRevoke(provisioning) : null;
  }
}
