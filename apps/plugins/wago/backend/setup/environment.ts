/** The environment file of the runtime, with its single-use enrollment. */
import type { MqttServerConnectionConfig } from '@attraccess/plugins-backend-sdk';

export interface EnrollmentValues {
  hardwareId: string;
  imageId?: string;
  username: string;
  password: string;
  claimSecret: string;
  pairingCode: string;
}

export function enrollmentEnvironment(
  broker: MqttServerConnectionConfig,
  values: EnrollmentValues,
): { environment: string; caPem: string | undefined } {
  const verified = broker.useTls && !broker.tlsInsecure;
  const lines = [
    ...(values.imageId ? [`WAGO_RUNTIME_IMAGE_ID=${values.imageId}`] : []),
    `WAGO_HARDWARE_ID=${values.hardwareId}`,
    `WAGO_MQTT_URL=${broker.useTls ? 'mqtts' : 'mqtt'}://${broker.host}:${broker.port}`,
    `WAGO_MQTT_USERNAME=${values.username}`,
    `WAGO_MQTT_PASSWORD=${values.password}`,
    `WAGO_ENROLLMENT_SECRET=${values.claimSecret}`,
    `WAGO_PAIRING_CODE=${values.pairingCode}`,
    ...(broker.useTls && broker.tlsInsecure ? ['WAGO_MQTT_TLS_INSECURE=true'] : []),
    ...(broker.useTls && broker.tlsServername ? [`WAGO_MQTT_TLS_SERVERNAME=${broker.tlsServername}`] : []),
    ...(verified && broker.caCert ? ['NODE_EXTRA_CA_CERTS=/var/lib/attraccess-wago/mqtt-ca.pem'] : []),
  ];
  if (lines.some((line) => /[\r\n\0]/.test(line))) throw new Error('Invalid environment value');
  return { environment: lines.join('\n'), caPem: verified ? (broker.caCert ?? undefined) : undefined };
}
