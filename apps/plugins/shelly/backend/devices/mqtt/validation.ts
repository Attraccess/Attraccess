// Validation of the MQTT configuration request (PUT devices/:id/mqtt). Every rule that needs the device's current
// settings (is MQTT on, which user does it have) takes them as `current`, so the request is checked before anything
// is provisioned or pushed.
import { BadRequestException } from '@nestjs/common';
import type { DeviceMqttState, MqttTls } from '../../communication/mqtt-api.service';
import { MAX_PASSWORD_LENGTH } from '../limits';

export type MqttCredentialsBody =
  { mode: 'manual'; username?: string | null; password?: string | null } | { mode: 'provision'; mqttServerId?: number };

export interface MqttConfigBody {
  enabled?: boolean;
  host?: string;
  port?: number;
  tls?: MqttTls;
  clientId?: string;
  topicPrefix?: string;
  credentials?: MqttCredentialsBody;
}

export type MqttCredentialsRequest =
  { mode: 'manual'; username: string | null; password?: string } | { mode: 'provision'; mqttServerId: number };

/** A checked request. Host and port are the device's current ones when MQTT is being switched off. */
export interface MqttConfigRequest {
  enabled: boolean;
  host: string;
  port: number;
  tls: MqttTls;
  clientId?: string;
  topicPrefix?: string;
  credentials: MqttCredentialsRequest;
}

const TLS_VALUES: readonly MqttTls[] = ['off', 'verify', 'insecure'];
const MAX_HOST_LENGTH = 253;
const MAX_FIELD_LENGTH = 256;

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new BadRequestException(`${field} must be a string`);
  return value;
}

function checkLength(value: string, field: string, max = MAX_FIELD_LENGTH): void {
  if (value.length > max) throw new BadRequestException(`${field} must be at most ${max} characters`);
}

function validateHost(value: unknown): string {
  const typed = (optionalString(value, 'host') ?? '').trim();
  // An IPv6 address may be typed in brackets; the device's server value gets them added back.
  const host = /^\[[^\]]*\]$/.test(typed) ? typed.slice(1, -1).trim() : typed;
  if (!host) throw new BadRequestException('host is required');
  checkLength(host, 'host', MAX_HOST_LENGTH);
  if (host.includes('://')) throw new BadRequestException('host must not include a scheme such as mqtt://');
  if (/[\s/]/.test(host)) throw new BadRequestException('host must not contain spaces or slashes');
  // One colon is a port typed into the host field; several are an IPv6 address.
  if (host.split(':').length === 2 || /[[\]]/.test(host)) {
    throw new BadRequestException('host must not include the port; use the port field');
  }
  return host;
}

function validatePort(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) {
    throw new BadRequestException('port must be a whole number from 1 to 65535');
  }
  return value;
}

function validateTls(value: unknown, generation: number): MqttTls {
  const tls = value ?? 'off';
  if (!TLS_VALUES.includes(tls as MqttTls)) throw new BadRequestException('tls must be "off", "verify" or "insecure"');
  if (generation === 1 && tls !== 'off') throw new BadRequestException('Gen1 devices do not support MQTT over TLS');
  return tls as MqttTls;
}

/**
 * A client id or topic prefix: no spaces or MQTT wildcards, and (for the topic-forming Gen1 id) no slashes. Also
 * applied to the values the device reports when they form a provisioned broker user's topic policy.
 */
export function validateTopicPart(
  value: unknown,
  field: string,
  { allowSlash }: { allowSlash: boolean },
): string | undefined {
  const text = optionalString(value, field)?.trim();
  if (text === undefined) return undefined;
  if (!text) throw new BadRequestException(`${field} must not be empty`);
  checkLength(text, field);
  if (/[\s+#]/.test(text)) throw new BadRequestException(`${field} must not contain spaces, "+" or "#"`);
  if (!allowSlash && text.includes('/')) throw new BadRequestException(`${field} must not contain "/"`);
  if (text.startsWith('/') || text.endsWith('/'))
    throw new BadRequestException(`${field} must not start or end with "/"`);
  return text;
}

function validateManualCredentials(
  body: Extract<MqttCredentialsBody, { mode: 'manual' }>,
  enabled: boolean,
  current: DeviceMqttState,
): MqttCredentialsRequest {
  const username = optionalString(body.username, 'credentials.username')?.trim() || null;
  if (username) checkLength(username, 'credentials.username');
  const rawPassword = optionalString(body.password, 'credentials.password');
  // A blank password means "keep the device's current one"; a real one is used exactly as typed.
  const password = rawPassword?.trim() ? rawPassword : undefined;
  if (password !== undefined) checkLength(password, 'credentials.password', MAX_PASSWORD_LENGTH);
  if (!enabled) return { mode: 'manual', username, password };
  if (!username) throw new BadRequestException('credentials.username is required to enable MQTT');
  if (password === undefined && (!current.enabled || username !== current.username)) {
    throw new BadRequestException(
      current.enabled
        ? 'credentials.password is required when the username changes'
        : 'credentials.password is required while MQTT is off on the device',
    );
  }
  return { mode: 'manual', username, password };
}

function validateCredentials(body: unknown, enabled: boolean, current: DeviceMqttState): MqttCredentialsRequest {
  const credentials = body as MqttCredentialsBody | undefined;
  if (credentials?.mode === 'manual') return validateManualCredentials(credentials, enabled, current);
  if (credentials?.mode === 'provision') {
    const id = credentials.mqttServerId;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) {
      throw new BadRequestException('credentials.mqttServerId must be the id of an MQTT server');
    }
    return { mode: 'provision', mqttServerId: id };
  }
  throw new BadRequestException('credentials.mode must be "manual" or "provision"');
}

export function validateMqttConfig(
  body: MqttConfigBody | undefined,
  current: DeviceMqttState,
  generation: number,
): MqttConfigRequest {
  if (typeof body?.enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
  const enabled = body.enabled;
  const request: MqttConfigRequest = {
    enabled,
    host: enabled ? validateHost(body.host) : current.host,
    port: enabled ? validatePort(body.port) : current.port,
    tls: validateTls(body.tls, generation),
    clientId: validateTopicPart(body.clientId, 'clientId', { allowSlash: generation !== 1 }),
    // Gen1 topics are fixed as shellies/<clientId>/…: a prefix has nothing to apply to.
    topicPrefix:
      generation === 1 ? undefined : validateTopicPart(body.topicPrefix, 'topicPrefix', { allowSlash: true }),
    credentials: validateCredentials(body.credentials, enabled, current),
  };
  return request;
}
