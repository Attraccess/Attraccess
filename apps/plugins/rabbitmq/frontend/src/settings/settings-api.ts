// Frontend access to the plugin's per-server settings (ATT-1695): the port of the RabbitMQ management API.
// Mirrors backend/settings/service.ts.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';

export interface RabbitmqServerSettings {
  mqttServerId: number;
  // null uses the default port.
  managementPort: number | null;
  defaultManagementPort: number;
}

const api = createPluginApiClient('/api/rabbitmq/settings');

export function fetchSettings(mqttServerId: number): Promise<RabbitmqServerSettings> {
  return api.request<RabbitmqServerSettings>(`/${mqttServerId}`);
}

export function saveManagementPort(mqttServerId: number, managementPort: number | null) {
  return api.request<RabbitmqServerSettings>(`/${mqttServerId}`, { method: 'PUT', body: { managementPort } });
}

// Empty means the default; anything else must be a whole number from 1 to 65535. undefined: not a valid port.
export function parseManagementPort(value: string): number | null | undefined {
  if (value.trim() === '') return null;
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : undefined;
}
