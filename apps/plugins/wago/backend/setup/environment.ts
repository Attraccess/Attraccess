/** The environment file of the runtime, with its single-use enrollment. */
import type { MqttServerConnectionConfig } from '@attraccess/plugins-backend-sdk';

export interface EnrollmentValues {
  hardwareId: string;
  username: string;
  password: string;
  claimSecret: string;
  pairingCode: string;
}

/** The lines that say how the runtime reaches the MQTT server, and the private CA it needs for that. */
export function connectionEnvironment(
  broker: MqttServerConnectionConfig,
  { username, password }: { username: string; password: string },
): { lines: string[]; caPem: string | undefined } {
  const verified = broker.useTls && !broker.tlsInsecure;
  const lines = [
    `WAGO_MQTT_URL=${broker.useTls ? 'mqtts' : 'mqtt'}://${broker.host}:${broker.port}`,
    `WAGO_MQTT_USERNAME=${username}`,
    `WAGO_MQTT_PASSWORD=${password}`,
    ...(broker.useTls && broker.tlsInsecure ? ['WAGO_MQTT_TLS_INSECURE=true'] : []),
    ...(broker.useTls && broker.tlsServername ? [`WAGO_MQTT_TLS_SERVERNAME=${broker.tlsServername}`] : []),
    ...(verified && broker.caCert ? ['NODE_EXTRA_CA_CERTS=/var/lib/attraccess-wago/mqtt-ca.pem'] : []),
  ];
  if (lines.some((line) => /[\r\n\0]/.test(line))) throw new Error('Invalid environment value');
  return { lines, caPem: verified ? (broker.caCert ?? undefined) : undefined };
}

export function enrollmentEnvironment(
  broker: MqttServerConnectionConfig,
  values: EnrollmentValues,
): { environment: string; caPem: string | undefined } {
  const connection = connectionEnvironment(broker, values);
  const lines = [
    `WAGO_HARDWARE_ID=${values.hardwareId}`,
    ...connection.lines,
    `WAGO_ENROLLMENT_SECRET=${values.claimSecret}`,
    `WAGO_PAIRING_CODE=${values.pairingCode}`,
  ];
  if (lines.some((line) => /[\r\n\0]/.test(line))) throw new Error('Invalid environment value');
  return { environment: lines.join('\n'), caPem: connection.caPem };
}
