/** The permanent MQTT login of a controller: one identity per controller, limited to its own topics. */
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  commandTopic,
  configurationDesiredTopic,
  CONFIGURATION_PROTOCOL_VERSION,
  normalizeOperationalPrefix,
} from '../protocol/index';
import { controllerMqttIdentity } from './removal';

/** Creates the login on an MQTT server. One that exists there gets a new password. */
export async function provisionControllerLogin(
  context: PluginContext,
  {
    mqttServerId,
    hardwareId,
    operationalPrefix,
  }: Record<'hardwareId' | 'operationalPrefix', string> & { mqttServerId: number },
): Promise<{ username: string; password: string } | null> {
  const prefix = normalizeOperationalPrefix(operationalPrefix);
  const identity = controllerMqttIdentity(hardwareId);
  const credential = await context.getMqttCredentialProvisioning().provision({
    mqttServerId,
    identity,
    username: identity,
    vhost: '/',
    topicPolicy: {
      publish: [`${prefix}/v${CONFIGURATION_PROTOCOL_VERSION}/controllers/${hardwareId}/#`],
      subscribe: [configurationDesiredTopic(prefix, hardwareId), commandTopic(prefix, hardwareId)],
    },
  });
  return 'password' in credential ? { username: identity, password: credential.password } : null;
}
