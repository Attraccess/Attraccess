// What people do to a Zigbee network, for the audit log. Devices are known by their address, a connection by its ID.
import type {
  AuthenticatedRequest,
  PluginAuditDomainDeclaration,
  PluginAuditPrincipal,
  PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import type { BridgeConnection } from './bridge/connection';

const CONNECTION = 'zigbee.connection';
const NAME = { type: 'string', maxLength: 500 } as const;
const PLACE = { name: NAME, mqttServerId: { type: 'number', integer: true, min: 1 }, baseTopic: NAME } as const;
const DEVICE = { ...PLACE, device: { type: 'string', pattern: '0x[0-9a-f]{16}' }, deviceName: NAME } as const;

const ACTIONS = {
  'zigbee.connection_created': PLACE,
  'zigbee.connection_updated': PLACE,
  'zigbee.connection_deleted': PLACE,
  'zigbee.pairing_started': PLACE,
  'zigbee.device_force_removed': DEVICE,
  'zigbee.firmware_update_started': DEVICE,
} as const;

export const ZIGBEE_AUDIT_DOMAIN: PluginAuditDomainDeclaration = {
  domain: 'zigbee',
  labels: { en: 'Zigbee', de: 'Zigbee' },
  actions: Object.entries(ACTIONS).map(([action, details]) => ({ action, subjectTypes: [CONNECTION], details })),
};

function principalOf({ user }: AuthenticatedRequest): PluginAuditPrincipal {
  return {
    userId: user.id,
    authenticationMethod: user.authenticationMethod ?? 'session',
    ...(user.apiTokenId === undefined ? {} : { apiTokenId: user.apiTokenId }),
  };
}

/** Recorded once it happened. A host without an audit log, or one that fails, never fails the request. */
export async function audit(
  context: PluginContext,
  request: AuthenticatedRequest,
  action: keyof typeof ACTIONS,
  { config }: Pick<BridgeConnection, 'config'>,
  device?: { ieee: string; name: string },
): Promise<void> {
  try {
    await context.audit?.record({
      action,
      operationId: randomUUID(),
      principal: principalOf(request),
      outcome: 'succeeded',
      subject: { type: CONNECTION, id: config.id },
      details: {
        ...(config.name ? { name: config.name } : {}),
        mqttServerId: config.mqttServerId,
        baseTopic: config.baseTopic,
        ...(device ? { device: device.ieee, deviceName: device.name } : {}),
      },
    });
  } catch (error) {
    context.logger.warn?.(`Zigbee2MQTT: ${action} was not recorded in the audit log: ${String(error)}`);
  }
}
