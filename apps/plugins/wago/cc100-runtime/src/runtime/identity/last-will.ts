import { LAST_WILL_TOPIC } from '../../../../shared/capabilities';
import { PROTOCOL_VERSION } from '../configuration/validation';

/** One process stream and the number of its current MQTT connection, both repeated in every message it publishes. */
export type ConnectionIdentity = { streamId: string; connection: number };

/**
 * The will of one connection. It names that connection, so a will the broker delivers after the same process has
 * already reconnected cannot mark the controller offline.
 */
export function lastWill(prefix: string, hardwareId: string, identity: ConnectionIdentity) {
  return {
    topic: `${prefix.replace(/^\/+|\/+$/g, '')}/v${PROTOCOL_VERSION}/controllers/${hardwareId}/${LAST_WILL_TOPIC}`,
    payload: Buffer.from(JSON.stringify(identity)),
    qos: 1 as const,
    retain: false,
  };
}
