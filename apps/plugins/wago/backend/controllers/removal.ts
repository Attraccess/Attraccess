import type { WagoController } from './entity';

/** The broker user of the controller's own MQTT credential. */
export const controllerMqttIdentity = (hardwareId: string) => `wago-controller-${hardwareId}`;

/** The MQTT server holding the controller's own broker credential, if it has one. */
export const controllerCredentialServerId = (
  controller: Pick<WagoController, 'credentialMqttServerId' | 'trustState' | 'mqttServerId'>,
): number | null =>
  controller.credentialMqttServerId ?? (controller.trustState === 'claimed' ? controller.mqttServerId : null);
