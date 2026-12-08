// Device-side MQTT configuration (ATT-499): read and write the broker settings of a WiFi Shelly, and tell whether a
// Gen4 device runs in Zigbee mode (it is then reached through Zigbee2MQTT, not through its own MQTT client).
// Gen1 uses `/settings` + `/settings/mqtt` + `/reboot`, Gen2+ the `MQTT.*` RPC methods.
import { Inject, Injectable } from '@nestjs/common';
import { ShellyHttpClient, ShellyNetworkError, ShellyUnauthorizedError, type DeviceCredentials } from './http-client';

interface DeviceTarget extends DeviceCredentials {
  ipAddress: string;
  generation: number;
}

/**
 * TLS towards the broker. Gen2+ maps it to `ssl_ca`: `off` → null, `verify` → the built-in CA bundle (`ca.pem`),
 * `insecure` → `*` (no certificate check). Gen1 has no MQTT TLS.
 */
export type MqttTls = 'off' | 'verify' | 'insecure';

export const DEFAULT_MQTT_PORT = 1883;

/** The device's MQTT settings as it reports them. Never carries a password. */
export interface DeviceMqttState {
  enabled: boolean;
  host: string;
  port: number;
  tls: MqttTls;
  username: string | null;
  /** Gen1 `mqtt.id`, Gen2+ `client_id` (the device id when the device uses its default). */
  clientId: string | null;
  /** Gen2+ `topic_prefix` (the device id when unset); always null on Gen1, whose topics are `shellies/<clientId>/…`. */
  topicPrefix: string | null;
  connected: boolean;
  /** Stable device id (Gen2+ `/shelly` `id`, Gen1 `device.hostname`), the base of a provisioned broker username. */
  deviceId: string | null;
}

export interface DeviceMqttConfigInput {
  enabled: boolean;
  host: string;
  port: number;
  tls: MqttTls;
  username: string | null;
  /** Omitted: the device keeps its current password. */
  password?: string;
  /** Omitted: the device keeps its current value. */
  clientId?: string;
  /** Gen2+ only. Omitted: the device keeps its current value. */
  topicPrefix?: string;
}

interface Gen1Settings {
  mqtt?: { enable?: boolean; server?: string; user?: string; id?: string };
  device?: { hostname?: string };
}

interface Gen2MqttConfig {
  enable?: boolean;
  server?: string | null;
  client_id?: string | null;
  user?: string | null;
  ssl_ca?: string | null;
  topic_prefix?: string | null;
}

/** `host:port` (or `[v6]:port`) as the device stores it; a missing port is the MQTT default. */
export function parseMqttServer(server: string | null | undefined): { host: string; port: number } {
  const value = (server ?? '').trim();
  if (!value) return { host: '', port: DEFAULT_MQTT_PORT };
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(value);
  if (bracketed) return { host: bracketed[1], port: bracketed[2] ? Number(bracketed[2]) : DEFAULT_MQTT_PORT };
  const colon = value.lastIndexOf(':');
  // Exactly one colon followed by digits is a port; more colons without brackets is a bare IPv6 address.
  if (colon > 0 && value.indexOf(':') === colon && /^\d+$/.test(value.slice(colon + 1))) {
    return { host: value.slice(0, colon), port: Number(value.slice(colon + 1)) };
  }
  return { host: value, port: DEFAULT_MQTT_PORT };
}

/** The device's `server` value; an IPv6 literal gets brackets so the port stays unambiguous. */
export function formatMqttServer(host: string, port: number): string {
  return `${host.includes(':') ? `[${host}]` : host}:${port}`;
}

function tlsFromSslCa(sslCa: string | null | undefined): MqttTls {
  if (!sslCa) return 'off';
  return sslCa === '*' ? 'insecure' : 'verify';
}

const SSL_CA: Record<MqttTls, string | null> = { off: null, verify: 'ca.pem', insecure: '*' };

function nonEmpty(value: string | null | undefined): string | null {
  return value?.trim() ? value : null;
}

@Injectable()
export class ShellyMqttApiService {
  // esbuild does not emit decorator metadata: inject by an explicit token.
  constructor(@Inject(ShellyHttpClient) private readonly http: ShellyHttpClient) {}

  async getMqttState(target: DeviceTarget): Promise<DeviceMqttState> {
    const base = `http://${target.ipAddress}`;
    if (target.generation === 1) {
      const [settings, status] = await Promise.all([
        this.http.getJson(`${base}/settings`, target) as Promise<Gen1Settings>,
        this.http.getJson(`${base}/status`, target) as Promise<{ mqtt?: { connected?: boolean } }>,
      ]);
      const mqtt = settings.mqtt ?? {};
      // Only the named fields are copied: whatever else the device reports (a password included) never leaves here.
      return {
        enabled: mqtt.enable === true,
        ...parseMqttServer(mqtt.server),
        tls: 'off',
        username: nonEmpty(mqtt.user),
        clientId: nonEmpty(mqtt.id),
        topicPrefix: null,
        connected: status.mqtt?.connected === true,
        deviceId: nonEmpty(settings.device?.hostname),
      };
    }

    const [config, status, info] = await Promise.all([
      this.http.getJson(`${base}/rpc/MQTT.GetConfig`, target) as Promise<Gen2MqttConfig>,
      this.http.getJson(`${base}/rpc/MQTT.GetStatus`, target) as Promise<{ connected?: boolean }>,
      this.http.getJson(`${base}/shelly`, target) as Promise<{ id?: string }>,
    ]);
    const deviceId = nonEmpty(info.id);
    return {
      enabled: config.enable === true,
      ...parseMqttServer(config.server),
      tls: tlsFromSslCa(config.ssl_ca),
      username: nonEmpty(config.user),
      clientId: nonEmpty(config.client_id) ?? deviceId,
      topicPrefix: nonEmpty(config.topic_prefix) ?? deviceId,
      connected: status.connected === true,
      deviceId,
    };
  }

  /**
   * Writes the settings and restarts the device so they apply (Gen1 always, Gen2+ when it asks for it). Resolves to
   * whether a restart was asked for, and whether the device failed to confirm it (the settings may then not apply until
   * it is restarted by hand).
   */
  async setMqttConfig(
    target: DeviceTarget,
    input: DeviceMqttConfigInput,
  ): Promise<{ rebooted: boolean; restartUnconfirmed: boolean }> {
    const base = `http://${target.ipAddress}`;
    if (target.generation === 1) {
      const url = new URL(`${base}/settings/mqtt`);
      url.searchParams.set('mqtt_enable', input.enabled ? 'true' : 'false');
      if (input.enabled) {
        url.searchParams.set('mqtt_server', formatMqttServer(input.host, input.port));
        url.searchParams.set('mqtt_user', input.username ?? '');
        if (input.password !== undefined) url.searchParams.set('mqtt_pass', input.password);
        if (input.clientId !== undefined) url.searchParams.set('mqtt_id', input.clientId);
      }
      await this.http.getJson(url.toString(), target);
      const restarted = await this.restart(() => this.http.getJson(`${base}/reboot`, target));
      return { rebooted: true, restartUnconfirmed: !restarted };
    }

    const config: Record<string, unknown> = { enable: input.enabled };
    if (input.enabled) {
      config.server = formatMqttServer(input.host, input.port);
      if (input.clientId !== undefined) config.client_id = input.clientId;
      config.user = input.username;
      if (input.password !== undefined) config.pass = input.password;
      config.ssl_ca = SSL_CA[input.tls];
      if (input.topicPrefix !== undefined) config.topic_prefix = input.topicPrefix;
    }
    const result = (await this.http.postJson(`${base}/rpc/MQTT.SetConfig`, { config }, target)) as {
      restart_required?: boolean;
    } | null;
    if (result?.restart_required !== true) return { rebooted: false, restartUnconfirmed: false };
    const restarted = await this.restart(() => this.http.postJson(`${base}/rpc/Shelly.Reboot`, {}, target));
    return { rebooted: true, restartUnconfirmed: !restarted };
  }

  /**
   * The restart after the settings were written. Its failure does not undo the write, so it is not a failed push; it
   * is reported, since the device may keep its old connection until it restarts.
   */
  private async restart(call: () => Promise<unknown>): Promise<boolean> {
    try {
      await call();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Whether the device runs in Zigbee mode (Gen4 `Zigbee.GetConfig` → `enable: true`). Gen1 and devices without a
   * Zigbee radio (404 "No handler") are not; any other answer counts as not Zigbee too; a later SetConfig on a
   * Zigbee device fails on its own. A refused admin password and an unreachable device are passed on, so the caller
   * reports them (and does not wait for the device a second time).
   */
  async getZigbeeMode(target: DeviceTarget): Promise<boolean> {
    if (target.generation === 1) return false;
    try {
      const config = (await this.http.getJson(`http://${target.ipAddress}/rpc/Zigbee.GetConfig`, target)) as {
        enable?: boolean;
      } | null;
      return config?.enable === true;
    } catch (err) {
      if (err instanceof ShellyUnauthorizedError || err instanceof ShellyNetworkError) throw err;
      return false;
    }
  }
}
