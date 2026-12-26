// MQTT configuration of a WiFi Shelly (ATT-499): read the device's broker settings, push new ones, and create, rotate
// and revoke the device's own broker user through the host's broker credential provisioning (ACCESS_MQTT_SERVERS).
//
// Only the broker username and server id of a user Attraccess created are stored (to rotate and revoke it). The
// generated password goes to the device and nowhere else; the broker address lives on the device.
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { MqttCredentialRequest, MqttTopicPolicy, PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  DEFAULT_MQTT_PORT,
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
import { validateMqttConfig, validateTopicPart, type MqttConfigRequest } from './validation';
import type { ShellyMqttConfigDto } from '../dto';

// The host hands each plugin its PluginContext under this token; recreated locally (see plugin.ts).
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/** RabbitMQ-style default vhost, as WAGO uses it. */
const VHOST = '/';

export const ZIGBEE_MODE_MESSAGE = 'device is in Zigbee mode; it is reached through Zigbee2MQTT, not device-side MQTT';

const NO_PROVISIONING_MESSAGE =
  'The selected MQTT server has no automatic broker user provisioning. Use manual credentials.';

const PREVIOUS_REMOVED_HINT =
  "The device's previous broker user was already removed, so the device cannot connect until this is saved again. Save again to retry.";

/** Prefix of every broker user this plugin creates; nothing else is ever removed on its behalf. */
const USERNAME_PREFIX = 'shelly-';

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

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
  /** The settings were written but the device did not confirm the restart that applies them. */
  restartUnconfirmed: boolean;
}

/** What became of a broker user Attraccess tried to remove. */
type RevokeOutcome = 'removed' | 'kept' | 'failed';

export interface MqttProvisioningAvailability {
  available: boolean;
  providerName: string | null;
}

type DeviceWithGeneration = ShellyDevice & { generation: number };

/** The broker user of a device: `shelly-<device id>`, lowercased, so it survives an IP change. */
export function provisionedUsername(deviceId: string): string {
  return `${USERNAME_PREFIX}${deviceId}`.toLowerCase();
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

/**
 * The broker user to create for the device. The device may report anything: what forms the user's topic permissions
 * is checked like typed input, so a reported "+" or "#" cannot widen them beyond the device's own topics.
 */
function brokerUserRequest(
  generation: number,
  state: DeviceMqttState,
  request: MqttConfigRequest,
  mqttServerId: number,
): MqttCredentialRequest {
  if (!state.deviceId) throw new BadGatewayException('the device did not report its id');
  const deviceId = validateTopicPart(state.deviceId, 'device id', { allowSlash: false }) ?? state.deviceId;
  const clientId =
    validateTopicPart(request.clientId ?? state.clientId ?? deviceId, 'clientId', { allowSlash: generation !== 1 }) ??
    deviceId;
  const topicPrefix =
    validateTopicPart(request.topicPrefix ?? state.topicPrefix ?? deviceId, 'topicPrefix', { allowSlash: true }) ??
    deviceId;
  return {
    mqttServerId,
    // The MQTT client id the device connects with: brokers scope its session (RabbitMQ: its subscription queues) by it.
    identity: clientId,
    username: provisionedUsername(deviceId),
    vhost: VHOST,
    topicPolicy: mqttTopicPolicy(generation, clientId, topicPrefix),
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
  /** Removing the previous broker user was already attempted, before the new one was created (server switch). */
  previousHandled: boolean;
  /** ... and it succeeded: the device has no working broker user until the push succeeds. */
  previousRemoved: boolean;
  /** That previous user, when removing it failed. */
  revokeFailed: MqttProvisioning | null;
}

/** The device's settings after a push, built field by field so nothing from the input (its password) leaks in. */
function appliedState(before: DeviceMqttState, input: DeviceMqttConfigInput): DeviceMqttState {
  if (!input.enabled) return { ...before, enabled: false, connected: false };
  return {
    ...before,
    enabled: true,
    host: input.host,
    port: input.port,
    tls: input.tls,
    username: input.username,
    clientId: input.clientId ?? before.clientId,
    topicPrefix: input.topicPrefix ?? before.topicPrefix,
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
          port: DEFAULT_MQTT_PORT,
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
  async configure(device: DeviceWithGeneration, body: ShellyMqttConfigDto): Promise<MqttConfigureResponse> {
    const read = await this.readDevice(device);
    if (read.zigbeeMode) throw new ConflictException(ZIGBEE_MODE_MESSAGE);
    const request = validateMqttConfig(body, read.state, device.generation);
    const previous = await this.registry.findMqttProvisioning(device.id);
    const { credentials } = request;
    if (request.enabled && previous && credentials.mode === 'manual' && credentials.username === previous.username) {
      // Switching to manual removes that user from the broker, so the device could no longer connect with it.
      throw new BadRequestException(
        `"${previous.username}" is the broker user Attraccess created for this device. Keep "Create broker user automatically" or use another username.`,
      );
    }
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
    let pushed: { rebooted: boolean; restartUnconfirmed: boolean };
    try {
      pushed = await this.callDevice(device, (target) => this.mqttApi.setMqttConfig(target, input));
    } catch (err) {
      throw await this.pushFailed(err, planned, device.id, previous);
    }

    await this.registry.saveMqttProvisioning(device.id, planned.provisioning);
    let revokeFailed = planned.revokeFailed;
    if (!planned.previousHandled && previous && !sameIdentity(previous, planned.provisioning)) {
      revokeFailed = await this.tryRevoke(device.id, previous);
    }

    // A restarting device does not answer for a while: report what was applied (not yet connected) and let the
    // client poll. Without a restart the device is asked again; if that read fails, the save still succeeded.
    const applied = () =>
      this.toResponse(device, { state: appliedState(read.state, input), zigbeeMode: false }, planned.provisioning);
    const state = pushed.rebooted ? applied() : await this.getState(device).catch(applied);
    return { ...state, revokeFailed, restartUnconfirmed: pushed.restartUnconfirmed };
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
        previousHandled: false,
        previousRemoved: false,
        revokeFailed: null,
      };
    }

    const brokerRequest = brokerUserRequest(device.generation, state, request, credentials.mqttServerId);
    const { username } = brokerRequest;
    if (!(await this.provisioningAvailability(credentials.mqttServerId)).available) {
      throw new ConflictException(NO_PROVISIONING_MESSAGE);
    }
    const rotate = sameIdentity(previous, { mqttServerId: credentials.mqttServerId, username });
    // The device's broker username is the same on every server, and two Attraccess MQTT servers can be one broker
    // under two addresses (e.g. 127.0.0.1 and the LAN IP). Removing the old user after creating the new one would then
    // remove the new one, so on a server switch the old user goes first.
    const replaced = previous && !rotate && previous.username === username ? previous : null;
    const outcome = replaced ? await this.revoke(device.id, replaced) : null;
    const revokeFailed = outcome === 'failed' ? replaced : null;
    const previousRemoved = outcome === 'removed';
    if (previousRemoved) await this.registry.saveMqttProvisioning(device.id, null);
    const result = await this.writeBrokerUser(
      brokerRequest,
      rotate,
      previousRemoved ? ` ${PREVIOUS_REMOVED_HINT}` : '',
    );
    return {
      username: result.username,
      password: result.password,
      provisioning: { mqttServerId: credentials.mqttServerId, username: result.username },
      created: !rotate,
      previousHandled: !!replaced,
      previousRemoved,
      revokeFailed,
    };
  }

  /** Creates or rotates the broker user. `hint` is added to any error (the previous user may already be gone). */
  private async writeBrokerUser(
    request: MqttCredentialRequest,
    rotate: boolean,
    hint: string,
  ): Promise<{ username: string; password: string }> {
    const provisioning = this.context.getMqttCredentialProvisioning();
    let result: Awaited<ReturnType<typeof provisioning.provision>>;
    try {
      result = rotate ? await provisioning.rotate(request) : await provisioning.provision(request);
    } catch (err) {
      // A refused request (400, 409) is the admin's to fix; anything else is the broker failing.
      const status = err instanceof HttpException ? err.getStatus() : 0;
      if (status === 400 || status === 409) throw new HttpException(`${errorMessage(err)}${hint}`, status);
      throw new BadGatewayException(`The broker user could not be created: ${errorMessage(err)}${hint}`);
    }
    if (!('password' in result)) {
      // No provider answered after all: nothing was created, so nothing is pushed either.
      throw new ConflictException(`${NO_PROVISIONING_MESSAGE}${hint}`);
    }
    return result;
  }

  /** The error for a failed push, after removing a broker user this request created for it. */
  private async pushFailed(
    err: unknown,
    planned: PlannedCredentials,
    deviceId: number,
    previous: MqttProvisioning | null,
  ): Promise<HttpException> {
    if (!planned.provisioning) return toDeviceCommunicationException(err);
    const reason = errorMessage(err);
    if (!planned.created) {
      // A rotation already replaced the password on the broker; the device still has the old one.
      return new BadGatewayException(
        `${reason} The broker user's password was already replaced, so the device cannot connect until this is saved again. Save again to retry.`,
      );
    }
    const failed = await this.tryRevoke(deviceId, planned.provisioning);
    if (failed) {
      const hint = planned.previousRemoved ? ` ${PREVIOUS_REMOVED_HINT}` : '';
      // Kept on record (unless the previous user still is), so the next save reuses it and deleting the device
      // removes it.
      if (!previous || planned.previousRemoved) {
        await this.registry.saveMqttProvisioning(deviceId, failed);
        return new BadGatewayException(
          `${reason} The broker user "${failed.username}" created for the device could not be removed; saving again reuses it.${hint}`,
        );
      }
      return new BadGatewayException(
        `${reason} The broker user "${failed.username}" created for the device could not be removed; remove it by hand.${hint}`,
      );
    }
    return planned.previousRemoved
      ? new BadGatewayException(`${reason} ${PREVIOUS_REMOVED_HINT}`)
      : toDeviceCommunicationException(err);
  }

  /** Removes a broker user, best effort. Returns it when that failed, so the admin can remove it by hand. */
  private async tryRevoke(deviceId: number, provisioning: MqttProvisioning): Promise<MqttProvisioning | null> {
    return (await this.revoke(deviceId, provisioning)) === 'failed' ? provisioning : null;
  }

  /**
   * Removes a broker user, best effort. A user this plugin did not name, or one another device record still holds (the
   * same Shelly added again under a new IP), is kept. Removal is keyed by username (the identity a user was created
   * with is the device's client id at the time, which is not stored).
   */
  private async revoke(deviceId: number, provisioning: MqttProvisioning): Promise<RevokeOutcome> {
    if (!provisioning.username.startsWith(USERNAME_PREFIX)) {
      this.context.logger.warn(`Not removing MQTT user ${provisioning.username}: it was not created by this plugin.`);
      return 'kept';
    }
    if (await this.registry.isMqttProvisioningHeldElsewhere(deviceId, provisioning)) return 'kept';
    try {
      const manual = await this.context.getMqttCredentialProvisioning().revoke({
        mqttServerId: provisioning.mqttServerId,
        identity: provisioning.username,
        username: provisioning.username,
        vhost: VHOST,
      });
      if (!manual) return 'removed';
      this.context.logger.warn(`No broker provider removed MQTT user ${provisioning.username}; remove it by hand.`);
    } catch (err) {
      this.context.logger.warn(`Could not remove MQTT user ${provisioning.username}: ${errorMessage(err)}`);
    }
    return 'failed';
  }

  /** On device removal: removes the broker user Attraccess created for it. Returns it when that failed. */
  async revokeForDevice(deviceId: number): Promise<MqttProvisioning | null> {
    const provisioning = await this.registry.findMqttProvisioning(deviceId);
    return provisioning ? this.tryRevoke(deviceId, provisioning) : null;
  }
}
