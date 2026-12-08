// Pure helpers of the MQTT drawer's form: initial values from the device, prefill from an Attraccess MQTT server,
// the "is this address only reachable from here" hint, and the request body.
import type { TranslationMessage } from '@attraccess/plugins-frontend-ui';
import type { AttraccessMqttServer, MqttTls, ShellyMqttConfigInput, ShellyMqttState } from '../../api';

export type MqttCredentialsMode = 'manual' | 'provision';

export interface MqttFormValues {
  enabled: boolean;
  host: string;
  /** As typed; parsed on save. */
  port: string;
  tls: MqttTls;
  clientId: string;
  topicPrefix: string;
  mode: MqttCredentialsMode;
  username: string;
  /** Empty keeps the device's current password (manual mode). */
  password: string;
}

export function initialMqttFormValues(state: ShellyMqttState): MqttFormValues {
  return {
    // A device that has MQTT off is opened to turn it on (its host is no hint: Gen1 always reports a factory default),
    // except in Zigbee mode, where the read-only form shows MQTT off.
    enabled: !state.zigbeeMode,
    host: state.host,
    port: String(state.port || 1883),
    tls: state.tls,
    clientId: state.clientId ?? '',
    topicPrefix: state.topicPrefix ?? '',
    mode: state.provisioned ? 'provision' : 'manual',
    username: state.provisioned ? '' : (state.username ?? ''),
    password: '',
  };
}

/**
 * Copies only the address and TLS of an Attraccess MQTT server. Never its username or password: the device gets its
 * own credentials, and may need another address than the one Attraccess uses (e.g. the LAN IP instead of a docker
 * hostname). Gen1 has no MQTT TLS, so its TLS stays off.
 */
export function prefillFromServer(
  values: MqttFormValues,
  server: Pick<AttraccessMqttServer, 'host' | 'port' | 'useTls' | 'tlsInsecure'>,
  generation: number,
): MqttFormValues {
  const tls: MqttTls = !server.useTls ? 'off' : server.tlsInsecure ? 'insecure' : 'verify';
  return { ...values, host: server.host, port: String(server.port), tls: generation === 1 ? 'off' : tls };
}

/** Loopback addresses and single-label names (`mosquitto`): usually not reachable from the device's network. */
export function isLikelyUnreachableHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  if (!value) return false;
  if (value === 'localhost' || value === '::1' || value === '[::1]' || value.startsWith('127.')) return true;
  // A single label without dots, but not an IPv6 literal.
  return !value.includes('.') && !value.includes(':');
}

/** The request body; client id and prefix only when changed, so a device keeps its defaults otherwise. */
export function toMqttConfigInput(
  values: MqttFormValues,
  state: ShellyMqttState,
  mqttServerId: number | null,
): ShellyMqttConfigInput {
  const clientId = values.clientId.trim();
  const topicPrefix = values.topicPrefix.trim();
  return {
    enabled: values.enabled,
    host: values.host.trim(),
    port: Number(values.port.trim()),
    tls: state.generation === 1 ? 'off' : values.tls,
    clientId: clientId && clientId !== (state.clientId ?? '') ? clientId : undefined,
    topicPrefix:
      state.generation !== 1 && topicPrefix && topicPrefix !== (state.topicPrefix ?? '') ? topicPrefix : undefined,
    credentials:
      values.mode === 'provision' && mqttServerId !== null
        ? { mode: 'provision', mqttServerId }
        : { mode: 'manual', username: values.username.trim(), password: values.password || undefined },
  };
}

/**
 * The common mistakes the server would refuse, caught before saving so they show translated. The server stays the
 * authority (and has the full rules).
 */
export function mqttFormError(values: MqttFormValues, state: ShellyMqttState): TranslationMessage | null {
  if (!values.enabled) return null;
  if (!values.host.trim()) return { key: 'mqtt.hostRequired' };
  const port = Number(values.port.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { key: 'mqtt.portInvalid' };
  if (values.mode !== 'manual') return null;
  const username = values.username.trim();
  if (!username) return { key: 'mqtt.usernameRequired' };
  if (state.provisioned && username === state.provisioned.username) return { key: 'mqtt.usernameIsProvisioned' };
  if (!values.password && (!state.enabled || username !== state.username)) return { key: 'mqtt.passwordRequired' };
  return null;
}
