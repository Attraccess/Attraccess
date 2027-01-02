/** What a connection change needs from the request, and the MQTT login it gives the controller. */
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { isPrivateIpv4 } from '../../shared/private-address';
import type { WagoController } from '../controllers/entity';
import { sharesCredentialDestination } from '../controllers/credential-destination';
import { controllerMqttIdentity } from '../controllers/removal';
import type { WagoService } from '../controllers/service';
import { commandTopic, configurationDesiredTopic, normalizeOperationalPrefix } from '../protocol/index';
import { assertCommissioningBroker } from '../setup/broker-check';
import { connectionEnvironment } from '../setup/environment';
import type { ConnectionSettings } from './device-scripts';
import type { ConnectionChangeRecord } from './model';

/**
 * Whether a login made on the new server entry replaces the password of the previous one: two entries for one host
 * usually lead to one broker, and going back then needs the new password.
 */
export async function sharesLogins(
  context: PluginContext,
  previousId: number,
  next: { host: string },
): Promise<boolean> {
  const previous = await context.getMqttServerConfig(previousId).catch(() => null);
  return !!previous && (await sharesCredentialDestination(previous, next).catch(() => false));
}

/**
 * The MQTT server the controller moves to, ready before anything on the controller changes: checked, and keeping the
 * controller's current configuration. It may still keep an older one, which the controller would run.
 */
export async function connectionBroker(
  context: PluginContext,
  wago: WagoService,
  controller: WagoController,
  mqttServerId: number,
) {
  const broker = await context.getMqttServerConfig(mqttServerId);
  if (!broker) throw new NotFoundException(`MQTT server ${mqttServerId} not found`);
  assertCommissioningBroker(broker);
  // A server Attraccess cannot publish to could not be confirmed either.
  await wago.retainLatestConfiguration(controller, broker.id).catch(() => {
    throw new ConflictException('Attraccess cannot reach this MQTT server.');
  });
  return broker;
}

export async function provisionConnection(
  context: PluginContext,
  wago: WagoService,
  controller: WagoController,
  { renewed }: ConnectionChangeRecord,
  broker: NonNullable<Awaited<ReturnType<PluginContext['getMqttServerConfig']>>>,
): Promise<ConnectionSettings> {
  const { hardwareId } = controller;
  // Before the controller subscribes there: the server may still keep an older configuration for it.
  const identity = controllerMqttIdentity(hardwareId);
  const prefix = normalizeOperationalPrefix((await wago.getSettings()).operationalPrefix);
  const credential = await context
    .getMqttCredentialProvisioning()
    .provision({
      mqttServerId: broker.id,
      identity,
      username: identity,
      vhost: '/',
      topicPolicy: {
        publish: [`${prefix}/v1/controllers/${hardwareId}/#`],
        subscribe: [configurationDesiredTopic(prefix, hardwareId), commandTopic(prefix, hardwareId)],
      },
    })
    .catch(() => null);
  if (!credential || !('password' in credential))
    throw new ConflictException('The MQTT server could not create a login for the controller.');
  const { lines, caPem } = connectionEnvironment(broker, { username: identity, password: credential.password });
  const own = 'WAGO_MQTT_USE_ENV_CREDENTIALS=true';
  return {
    environment: [...lines, own],
    caPem: caPem ?? null,
    ...(renewed ? { override: [...lines.filter((line) => /^WAGO_MQTT_(USERNAME|PASSWORD)=/.test(line)), own] } : {}),
  };
}

export function connectionInput(body: unknown): { address: string; mqttServerId: number } {
  const input = (body ?? {}) as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => key !== 'address' && key !== 'mqttServerId') ||
    typeof input.address !== 'string' ||
    !isPrivateIpv4(input.address) ||
    !Number.isSafeInteger(input.mqttServerId) ||
    (input.mqttServerId as number) <= 0
  )
    throw new BadRequestException('Enter the IP address of the controller and an MQTT server.');
  return { address: input.address, mqttServerId: input.mqttServerId as number };
}
