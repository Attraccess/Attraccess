import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as dns from 'node:dns';
import * as net from 'node:net';
import * as tls from 'node:tls';
import * as mqtt from 'mqtt';
import type { MqttServerRecord } from '@attraccess/application-models';
import { EncryptionService } from '../../encryption/encryption.service';
import { buildMqttConnectionSettings } from '../mqtt-connection-options';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../mqtt-server-store.port';
import {
  MQTT_CONNECTION_TEST_STEPS,
  MqttConnectionTestResultDto,
  MqttConnectionTestStep,
  MqttConnectionTestStepDto,
  TestMqttConnectionDto,
} from './dtos/mqtt-connection-test.dto';

export const STEP_TIMEOUT_MS = 5_000;
/** The whole test; four steps of at most 5 s each. */
export const TOTAL_TIMEOUT_MS = 20_000;

type StepOutcome = { ok: true; message: string | null } | { ok: false; message: string };

class StepTimeout extends Error {
  constructor(ms: number) {
    super(`ETIMEDOUT: no answer within ${Math.round(ms / 1000)} s`);
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || (error as { code?: string }).code || error.name;
  return String(error);
}

/** Runs `work`, giving up after `ms`; what it opened is closed through the signal either way. */
async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new StepTimeout(ms)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function openTcp(host: string, port: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const end = () => socket.destroy();
    signal.addEventListener('abort', end, { once: true });
    socket.once('connect', () => {
      end();
      resolve();
    });
    socket.once('error', (error) => {
      end();
      reject(error);
    });
  });
}

/** The first address that accepts a connection; the error of the first one when none does. */
async function firstReachable(addresses: string[], port: number, signal: AbortSignal): Promise<string> {
  let firstError: unknown;
  for (const address of addresses) {
    try {
      await openTcp(address, port, signal);
      return address;
    } catch (error) {
      firstError ??= error;
    }
  }
  throw firstError;
}

function handshake(options: tls.ConnectionOptions, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(options);
    const end = () => socket.destroy();
    signal.addEventListener('abort', end, { once: true });
    socket.once('secureConnect', () => {
      const protocol = socket.getProtocol();
      end();
      resolve(protocol ?? 'TLS');
    });
    socket.once('error', (error) => {
      end();
      reject(error);
    });
    socket.once('close', () => reject(new Error('The connection closed during the TLS handshake')));
  });
}

function mqttLogin(url: string, options: mqtt.IClientOptions, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = mqtt.connect(url, options);
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      client.on('error', () => undefined);
      if (error) {
        client.end(true);
        reject(error);
      } else {
        // A clean disconnect, so the broker does not publish a last will.
        client.end(false, () => resolve());
      }
    };
    signal.addEventListener('abort', () => finish(new StepTimeout(STEP_TIMEOUT_MS)), { once: true });
    client.once('connect', () => finish());
    client.once('error', (error) => finish(error));
  });
}

/**
 * Tests connection settings that may not be saved yet, step by step: DNS, TCP, TLS, login. It opens its own
 * short connections with its own client ID and stores and records nothing, so the shared connection stays up.
 */
@Injectable()
export class MqttConnectionTestService {
  constructor(
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    private readonly encryption: EncryptionService,
  ) {}

  async test(dto: TestMqttConnectionDto): Promise<MqttConnectionTestResultDto> {
    const password = await this.resolvePassword(dto);
    const server = {
      id: dto.serverId ?? 0,
      name: 'connection test',
      host: dto.host.trim(),
      port: dto.port,
      username: dto.username || null,
      password,
      clientId: dto.clientId || null,
      useTls: dto.useTls === true,
      caCert: dto.caCert || null,
      tlsInsecure: dto.tlsInsecure === true,
      tlsServername: dto.tlsServername || null,
    } as MqttServerRecord;

    const steps: MqttConnectionTestStepDto[] = MQTT_CONNECTION_TEST_STEPS.map((step) => ({
      step,
      status: 'not_run',
      durationMs: null,
      message: null,
    }));
    const deadline = Date.now() + TOTAL_TIMEOUT_MS;
    // What the host name resolves to; the TCP step settles on the first address that answers.
    let addresses = [server.host];
    let failedStep: MqttConnectionTestStep | null = null;

    for (const entry of steps) {
      if (entry.step === 'tls' && !server.useTls) {
        Object.assign(entry, { status: 'skipped', message: 'TLS is off for this server' });
        continue;
      }
      const started = Date.now();
      const budget = Math.min(STEP_TIMEOUT_MS, deadline - started);
      const outcome = await this.runStep(entry.step, server, addresses, Math.max(budget, 1), (resolved) => {
        addresses = resolved;
      });
      Object.assign(entry, {
        status: outcome.ok ? 'ok' : 'failed',
        durationMs: Date.now() - started,
        message: outcome.message,
      });
      if (!outcome.ok) {
        failedStep = entry.step;
        break;
      }
    }
    return { ok: failedStep === null, failedStep, steps };
  }

  /** Without a password in the request, a saved server's password stands in unless the request clears it. */
  private async resolvePassword(dto: TestMqttConnectionDto): Promise<string | null> {
    if (dto.password) return dto.password;
    if (dto.password !== undefined || dto.clearPassword || dto.serverId === undefined) return null;
    const saved = await this.servers.findServer(dto.serverId);
    if (!saved) throw new NotFoundException(`MQTT server with ID ${dto.serverId} not found`);
    return saved.password ? (this.encryption.decryptIfEncrypted(saved.password) ?? saved.password) : null;
  }

  private async runStep(
    step: MqttConnectionTestStep,
    server: MqttServerRecord,
    addresses: string[],
    timeoutMs: number,
    resolved: (addresses: string[]) => void,
  ): Promise<StepOutcome> {
    try {
      const message = await within(timeoutMs, async (signal) => {
        switch (step) {
          case 'dns': {
            if (net.isIP(server.host)) return `${server.host} is an IP address`;
            const found = (await dns.promises.lookup(server.host, { all: true })).map(({ address }) => address);
            resolved(found);
            return `Resolved to ${found.join(', ')}`;
          }
          case 'tcp': {
            const reached = await firstReachable(addresses, server.port, signal);
            resolved([reached]);
            return `Connected to ${reached}:${server.port}`;
          }
          case 'tls': {
            const { options } = buildMqttConnectionSettings(server, null, {});
            const servername = options.servername ?? (net.isIP(server.host) ? undefined : server.host);
            const protocol = await handshake(
              {
                host: addresses[0],
                port: server.port,
                servername,
                ca: options.ca,
                rejectUnauthorized: options.rejectUnauthorized !== false,
              },
              signal,
            );
            return options.rejectUnauthorized === false
              ? `${protocol} handshake done, certificate not verified`
              : `${protocol} handshake done, certificate trusted`;
          }
          case 'login': {
            const base = server.clientId || 'attraccess';
            const { url, options } = buildMqttConnectionSettings(server, server.password, {
              // Not the live client's ID: the broker would drop that connection.
              clientId: `${base}-test-${randomBytes(4).toString('hex')}`,
              clean: true,
              reconnectPeriod: 0,
              resubscribe: false,
            });
            await mqttLogin(url, options, signal);
            return server.username ? `Logged in as ${server.username}` : 'Broker accepted the connection';
          }
        }
      });
      return { ok: true, message };
    } catch (error) {
      return { ok: false, message: errorText(error) };
    }
  }
}
