import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as dns from 'node:dns';
import * as net from 'node:net';
import type { MqttServerRecord } from '@attraccess/application-models';
import { firstReachable, LookupSlots, within } from '../../common/net/connection-steps';
import { buildMqttConnectionSettings, type MqttConnectionTarget } from '../mqtt-connection-options';
import { MqttClientIds } from '../mqtt-client-ids';
import { clientIdSettings } from './client-id-settings';
import { MqttServerService } from './mqtt-server.service';
import {
  MQTT_CONNECTION_TEST_STEPS,
  MqttConnectionTestResultDto,
  MqttConnectionTestStep,
  MqttConnectionTestStepDto,
  TestMqttConnectionDto,
} from './dtos/mqtt-connection-test.dto';
import { bareHost, errorText, handshake, mqttLogin } from './mqtt-connection-test.network';

export const STEP_TIMEOUT_MS = 5_000;
/** The whole test; four steps of at most 5 s each. */
export const TOTAL_TIMEOUT_MS = 20_000;
/** DNS lookups of connection tests that may run at once on one instance; another test is answered with 429. */
export const MAX_CONCURRENT_LOOKUPS = 2;

export const BUSY_MESSAGE =
  'Too many connection tests are resolving host names right now. Wait a few seconds and test again.';
export const SAVED_PASSWORD_WITHHELD_MESSAGE =
  'The saved password is only sent to the saved address and TLS settings. Type the password to test these settings.';

type StepOutcome = { ok: true; message: string | null } | { ok: false; message: string };
type Lookup = NonNullable<ReturnType<LookupSlots['take']>>;

/** The settings under test: the target, the password to log in with, and why the saved one is withheld, if it is. */
interface TestTarget extends MqttConnectionTarget {
  /** The ID the live connection would use; the test appends its own ending. */
  clientId: string;
  password: string | null;
  passwordWithheld: boolean;
}

type SavedTarget = Pick<MqttServerRecord, 'host' | 'port' | 'useTls' | 'caCert' | 'tlsServername' | 'tlsInsecure'>;

/**
 * Whether the request tests the saved server's address and TLS settings, so its saved password may be sent: the same
 * host, port and TLS switch, and with TLS the same CA and certificate host name and no looser verification.
 */
export function savedPasswordApplies(dto: TestMqttConnectionDto, saved: SavedTarget): boolean {
  if (dto.host.trim() !== saved.host.trim() || dto.port !== saved.port) return false;
  if ((dto.useTls === true) !== saved.useTls) return false;
  if (!saved.useTls) return true;
  return (
    (dto.caCert || null) === (saved.caCert || null) &&
    (dto.tlsServername || null) === (saved.tlsServername || null) &&
    (!dto.tlsInsecure || saved.tlsInsecure)
  );
}

/**
 * Tests connection settings that may not be saved yet, step by step: DNS, TCP, TLS, login. It opens its own
 * short connections with its own client ID and stores and records nothing, so the shared connection stays up.
 */
@Injectable()
export class MqttConnectionTestService {
  private readonly lookups = new LookupSlots(MAX_CONCURRENT_LOOKUPS);

  constructor(
    private readonly servers: MqttServerService,
    private readonly clientIds: MqttClientIds,
  ) {}

  /** Throws 429 when the DNS lookups of other tests fill every slot, 404 for an unknown saved server. */
  async test(dto: TestMqttConnectionDto): Promise<MqttConnectionTestResultDto> {
    const host = dto.host.trim();
    // Taken before anything else, so tests started together cannot all pass the check.
    const needsLookup = net.isIP(bareHost(host)) === 0;
    const lookup = needsLookup ? this.lookups.take() : null;
    if (needsLookup && !lookup) throw new HttpException(BUSY_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    try {
      return await this.run(dto, host, lookup);
    } finally {
      lookup?.release();
    }
  }

  private async run(
    dto: TestMqttConnectionDto,
    host: string,
    lookup: Lookup | null,
  ): Promise<MqttConnectionTestResultDto> {
    const target: TestTarget = {
      host,
      port: dto.port,
      username: dto.username || null,
      clientId: this.clientIds.forSettings(clientIdSettings(dto), dto.serverId),
      useTls: dto.useTls === true,
      caCert: dto.caCert || null,
      tlsInsecure: dto.tlsInsecure === true,
      tlsServername: dto.tlsServername || null,
      ...(await this.resolvePassword(dto)),
    };

    const steps: MqttConnectionTestStepDto[] = MQTT_CONNECTION_TEST_STEPS.map((step) => ({
      step,
      status: 'not_run',
      durationMs: null,
      message: null,
    }));
    const deadline = Date.now() + TOTAL_TIMEOUT_MS;
    // What the host name resolves to; the TCP step settles on the first address that answers.
    let addresses = [bareHost(host)];
    let failedStep: MqttConnectionTestStep | null = null;

    for (const entry of steps) {
      if (entry.step === 'tls' && !target.useTls) {
        Object.assign(entry, { status: 'skipped', message: 'TLS is off for this server' });
        continue;
      }
      const started = Date.now();
      const budget = Math.max(Math.min(STEP_TIMEOUT_MS, deadline - started), 1);
      const outcome = await this.runStep(entry.step, { target, addresses, budget, lookup }, (resolved) => {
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

  /**
   * A typed password wins; without one a saved server's password stands in unless the request clears it, and only
   * when the request still points at the saved address and TLS settings: otherwise the login step fails unsent.
   */
  private async resolvePassword(
    dto: TestMqttConnectionDto,
  ): Promise<Pick<TestTarget, 'password' | 'passwordWithheld'>> {
    if (dto.password) return { password: dto.password, passwordWithheld: false };
    const none = { password: null, passwordWithheld: false };
    if (dto.password !== undefined || dto.clearPassword || dto.serverId === undefined) return none;
    const saved = await this.servers.findOne(dto.serverId);
    if (!saved.password) return none;
    if (!savedPasswordApplies(dto, saved)) return { password: null, passwordWithheld: true };
    return { password: saved.password, passwordWithheld: false };
  }

  private async runStep(
    step: MqttConnectionTestStep,
    run: { target: TestTarget; addresses: string[]; budget: number; lookup: Lookup | null },
    resolved: (addresses: string[]) => void,
  ): Promise<StepOutcome> {
    const { target, addresses, budget } = run;
    const host = bareHost(target.host);
    // The certificate is checked against this name, as the live connection does (mqtt.js sets it for a host name).
    const servername = target.tlsServername ?? (net.isIP(host) ? undefined : host);
    try {
      const message = await within(budget, async (signal) => {
        switch (step) {
          case 'dns': {
            if (net.isIP(host) || !run.lookup) return `${host} is an IP address`;
            const found = (await run.lookup.occupy(dns.promises.lookup(host, { all: true }))).map(
              ({ address }) => address,
            );
            resolved(found);
            return `Resolved to ${found.join(', ')}`;
          }
          case 'tcp': {
            const reached = await firstReachable(addresses, target.port, budget, signal);
            resolved([reached]);
            return `Connected to ${net.isIPv6(reached) ? `[${reached}]` : reached}:${target.port}`;
          }
          case 'tls': {
            const { options } = buildMqttConnectionSettings(target, null, {});
            const protocol = await handshake(
              {
                host: addresses[0],
                port: target.port,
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
            if (target.passwordWithheld) throw new Error(SAVED_PASSWORD_WITHHELD_MESSAGE);
            const { url, options } = buildMqttConnectionSettings(target, target.password, {
              // Not the live client's ID: the broker would drop that connection.
              clientId: `${target.clientId}-test-${randomBytes(4).toString('hex')}`,
              clean: true,
              reconnectPeriod: 0,
              resubscribe: false,
            });
            // The address the TCP step reached, so mqtt.js does not resolve the name again; same TLS name check.
            const reached = { host: addresses[0], ...(target.useTls && servername ? { servername } : {}) };
            await mqttLogin(url, { ...options, ...reached }, signal);
            return target.username ? `Logged in as ${target.username}` : 'Broker accepted the connection';
          }
        }
      });
      return { ok: true, message };
    } catch (error) {
      return { ok: false, message: errorText(error) };
    }
  }
}
