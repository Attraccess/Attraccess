import type { MqttServerConnectionConfig, PluginContext } from '@attraccess/plugins-backend-sdk';
import { HttpException, HttpStatus } from '@nestjs/common';
import { tablesOf } from '../settings/storage';

/** The connection config of the core plus the management port this plugin keeps for the server. */
export type RabbitmqServerConfig = MqttServerConnectionConfig & {
  /** 1-65535; null uses the default of the management API. */
  readonly managementPort?: number | null;
};

type ConfigContext = Pick<PluginContext, 'getMqttServerConfig' | 'storage'>;

// The MQTT server's connection config (ACCESS_MQTT_SERVERS gates the call; the core decrypts the credentials), with
// the management port from the plugin's own storage; null for an unknown server.
export async function loadMqttServerConfig(
  context: ConfigContext,
  mqttServerId: number,
): Promise<RabbitmqServerConfig | null> {
  const config = await context.getMqttServerConfig(mqttServerId);
  if (!config) return null;
  const settings = await tablesOf(context).serverSettings.findOne({ where: { mqttServerId } });
  return { ...config, managementPort: settings?.managementPort ?? null };
}

// The same, or 404 for an unknown server.
export async function requireMqttServerConfig(
  context: ConfigContext,
  mqttServerId: number,
): Promise<RabbitmqServerConfig> {
  const config = await loadMqttServerConfig(context, mqttServerId);
  if (!config) {
    throw new HttpException('MQTT server not found.', HttpStatus.NOT_FOUND);
  }
  return config;
}

// Tolerant readers for management API JSON: older RabbitMQ versions omit fields
// or send other types, and none of that may crash a page.
export function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function rec(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(rec) : [];
}
