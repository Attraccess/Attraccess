// One MQTT connection to a printer: the pinned TLS socket, the login as `bblp`, the one report topic.
import { randomBytes } from 'node:crypto';
import { MqttClient } from 'mqtt';
import { PrinterError } from '../contract';
import type { BambuConfig } from './config';
import { type CertificatePin, openPinnedTls } from './tls';

export interface MqttSessionEvents {
  report(payload: Record<string, unknown>): void;
  closed(): void;
}

export interface MqttSession {
  fingerprint: string;
  publish(payload: object): Promise<void>;
  close(): void;
}

const MAX_REPORT_BYTES = 1024 * 1024;

/**
 * Connects, logs in and subscribes. Throws `PrinterError` (`auth_failed` for a wrong access code,
 * `CertificateChangedError` for another certificate than the pinned one).
 */
export async function openMqttSession(
  config: BambuConfig,
  pin: CertificatePin,
  timeoutMs: number,
  events: MqttSessionEvents,
): Promise<MqttSession> {
  const { socket, fingerprint } = await openPinnedTls(config.host, config.mqttPort, pin, timeoutMs);
  const topic = `device/${config.serial}`;
  const client = new MqttClient(() => socket, {
    clientId: `attraccess-${randomBytes(6).toString('hex')}`,
    username: 'bblp',
    password: config.accessCode,
    protocolVersion: 4,
    clean: true,
    keepalive: 30,
    reconnectPeriod: 0,
    connectTimeout: timeoutMs,
    resubscribe: false,
  });
  let closed = false;
  const close = () => {
    closed = true;
    client.end(true);
    socket.destroy();
  };

  await new Promise<void>((resolve, reject) => {
    const fail = (error: PrinterError) => {
      clearTimeout(timer);
      close();
      reject(error);
    };
    const timer = setTimeout(() => fail(new PrinterError('timeout')), timeoutMs);
    client.on('error', (error: Error & { code?: unknown }) =>
      fail(new PrinterError(error.code === 4 || error.code === 5 ? 'auth_failed' : 'unreachable')),
    );
    client.on('close', () => fail(new PrinterError('unreachable')));
    client.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  client.removeAllListeners('close');
  client.removeAllListeners('error');
  const lost = () => {
    if (closed) return;
    close();
    events.closed();
  };
  client.on('close', lost);
  client.on('error', lost);
  client.on('message', (_topic, message) => {
    if (message.length > MAX_REPORT_BYTES) return;
    try {
      const payload: unknown = JSON.parse(message.toString('utf8'));
      if (payload && typeof payload === 'object') events.report(payload as Record<string, unknown>);
    } catch {
      // Not JSON: nothing to read.
    }
  });
  // Exactly this topic: the printer drops a client that asks for a wildcard.
  client.subscribe(`${topic}/report`, { qos: 0 });

  return {
    fingerprint,
    publish: (payload) =>
      new Promise((resolve, reject) => {
        if (closed || !client.connected) return reject(new PrinterError('unreachable'));
        client.publish(`${topic}/request`, JSON.stringify(payload), { qos: 0 }, (error) =>
          error ? reject(new PrinterError('unreachable')) : resolve(),
        );
      }),
    close,
  };
}
