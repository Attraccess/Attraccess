/** Which MQTT server a setup connects the controller to, and what can be checked about it on this server. */
import { connect } from 'node:tls';
import type { MqttServerConnectionConfig, PluginContext } from '@attraccess/plugins-backend-sdk';
import { assertCommissioningBroker } from '../network/broker-check';
import { SetupError } from './failure';
import type { BrokerTarget } from './scripts';

const LOOPBACK = /^(localhost|localhost\.localdomain|127(\.\d{1,3}){3}|::1|0\.0\.0\.0)$/i;
const CERTIFICATE_ERROR = /CERT|SELF_SIGNED|UNABLE_TO|ALTNAME/;

/** A public certificate authority is checked from here; an unreachable server is left to the controller's check. */
function assertPublicCertificate(config: MqttServerConnectionConfig): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: config.host, port: config.port, servername: config.tlsServername || config.host });
    const done = (error?: NodeJS.ErrnoException) => {
      socket.destroy();
      if (error && CERTIFICATE_ERROR.test(error.code ?? '')) reject(new SetupError('mqtt-certificate'));
      else resolve();
    };
    socket.setTimeout(10_000, () => done());
    socket.once('secureConnect', () => done());
    socket.once('error', done);
  });
}

/** The WAGO default, else the only configured server, which the browser names. There is no choice in the setup. */
export async function setupBroker(
  context: PluginContext,
  defaultServerId: number | null,
  onlyServerId: number | undefined,
): Promise<MqttServerConnectionConfig> {
  const id = defaultServerId ?? onlyServerId;
  const config = id ? await context.getMqttServerConfig(id) : null;
  if (!config) throw new SetupError('mqtt-not-chosen');
  if (LOOPBACK.test(config.host)) throw new SetupError('mqtt-localhost');
  try {
    assertCommissioningBroker(config);
  } catch {
    throw new SetupError('mqtt-invalid');
  }
  const providers = await context.getMqttCredentialProvisioning().availableProviders(config.id);
  if (!providers.length) throw new SetupError('mqtt-no-provisioner');
  if (config.useTls && !config.tlsInsecure && !config.caCert) await assertPublicCertificate(config);
  return config;
}

export function brokerTarget(config: MqttServerConnectionConfig): BrokerTarget {
  const verified = config.useTls && !config.tlsInsecure;
  return {
    host: config.host,
    port: config.port,
    ...(verified && config.caCert ? { caCert: config.caCert } : {}),
    ...(config.useTls && config.tlsServername ? { serverName: config.tlsServername } : {}),
  };
}
