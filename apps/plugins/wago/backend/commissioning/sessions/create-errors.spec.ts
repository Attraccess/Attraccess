import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ConflictException } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { WagoService } from '../../controllers/service';
import { PLACEHOLDER_HOST_KEY_MESSAGE } from '../delivery/host-identity';
import { WAGO_SSH_FAILURE_MESSAGES } from '../delivery/ssh-errors';
import { WagoCommissioningService } from '../service';

jest.mock('node:child_process', () => ({ spawn: jest.fn() }));
jest.mock('node:net', () => ({ ...jest.requireActual('node:net'), connect: jest.fn() }));

const host = '10.0.0.1';
const MARKER = 'INJECTED-STDERR-MARKER';
const ed25519Line = `${host} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDAgkDen7MoWHDyyoWQXHPJjvkhMeDOoJN/gDqlXhmLx`;
const rsaLine = `${host} ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAAAgQC7`;

/** The server's first binary packet: an SSH_MSG_KEXINIT offering `hostKeys`. */
function kexinit(hostKeys: string): Buffer {
  const nameList = (value: string) => {
    const bytes = Buffer.from(value);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  const payload = Buffer.concat([
    Buffer.from([20]),
    Buffer.alloc(16),
    nameList('curve25519-sha256'),
    nameList(hostKeys),
    ...Array.from({ length: 8 }, () => nameList('')),
    Buffer.from([0]),
    Buffer.alloc(4),
  ]);
  const padding = 4;
  const header = Buffer.alloc(5);
  header.writeUInt32BE(1 + payload.length + padding);
  header[4] = padding;
  return Buffer.concat([header, payload, Buffer.alloc(padding)]);
}

type Port22 = { kind: 'error'; code: string } | { kind: 'not-ssh' } | { kind: 'ssh'; hostKeys: string };

/** What answers on port 22: the probe's socket. */
function fakePort22(behaviour: Port22) {
  jest.mocked(connect).mockImplementation((() => {
    const socket = Object.assign(new EventEmitter(), { write: jest.fn(), destroy: jest.fn() });
    setImmediate(() => {
      if (behaviour.kind === 'error') {
        socket.emit('error', Object.assign(new Error(`connect ${behaviour.code} ${MARKER}`), { code: behaviour.code }));
        return;
      }
      socket.emit('connect');
      if (behaviour.kind === 'not-ssh') {
        socket.emit('data', Buffer.from(`HTTP/1.1 400 Bad Request\r\nServer: ${MARKER}\r\n\r\n`));
        socket.emit('close');
      } else
        socket.emit(
          'data',
          Buffer.concat([Buffer.from(`SSH-2.0-dropbear_${MARKER}\r\n`), kexinit(behaviour.hostKeys)]),
        );
    });
    return socket;
  }) as never);
}

type Tool = { code: number; stdout?: string } | { error: string };

/** ssh-keyscan answers per `-t` type from `served`; ssh-keygen fingerprints each line with `fingerprints`. */
function fakeTools(
  keyscan: (types: string[]) => Tool,
  fingerprints: Record<string, { bits: number; fingerprint: string }> = {},
) {
  jest.mocked(spawn).mockImplementation(((command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: jest.fn(),
      exitCode: null,
      stdin: Object.assign(new EventEmitter(), {
        end: () => {
          void (async () => {
            let result: Tool;
            if (command === 'ssh-keyscan') result = keyscan(args[args.indexOf('-t') + 1].split(','));
            else if (command === 'ssh-keygen') {
              const lines = (await readFile(args[1], 'utf8')).split('\n').filter(Boolean);
              result = {
                code: 0,
                stdout: lines
                  .map((line) => `${fingerprints[line].bits} ${fingerprints[line].fingerprint} ${host} (X)\n`)
                  .join(''),
              };
            } else throw new Error(`Unexpected fixture process ${command}`);
            child.stderr.emit('data', Buffer.from(`${MARKER}\n`));
            if ('error' in result) {
              child.emit(
                'error',
                Object.assign(new Error(`spawn ${command} ${result.error} ${MARKER}`), { code: result.error }),
              );
              return;
            }
            if (result.stdout) child.stdout.emit('data', Buffer.from(result.stdout));
            child.emit('close', result.code);
          })();
        },
      }),
    });
    return child;
  }) as never);
}

const servedOnly =
  (lines: Record<string, string>) =>
  (types: string[]): Tool => ({
    code: 0,
    stdout: types
      .filter((type) => lines[type])
      .map((type) => `${lines[type]}\n`)
      .join(''),
  });

describe('commissioning create() reports each host-key scan failure with its own fixed text', () => {
  afterEach(() => jest.resetAllMocks());

  it.each<[string, Port22, (types: string[]) => Tool, Record<string, { bits: number; fingerprint: string }>, string]>([
    [
      'an unreachable controller',
      { kind: 'error', code: 'EHOSTUNREACH' },
      () => ({ code: 1 }),
      {},
      `The controller at ${host} did not answer on SSH port 22 (no route or timed out). Check its power, cable and IP address.`,
    ],
    [
      'a controller with SSH disabled',
      { kind: 'error', code: 'ECONNREFUSED' },
      () => ({ code: 1 }),
      {},
      `The controller at ${host} refused the connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.`,
    ],
    [
      'a server on port 22 that is not SSH',
      { kind: 'not-ssh' },
      () => ({ code: 1 }),
      {},
      `Something answered on port 22 at ${host}, but it is not an SSH server. Check the controller's IP address.`,
    ],
    [
      'a controller that offers only DSS',
      { kind: 'ssh', hostKeys: 'ssh-dss' },
      // ssh-keyscan exits non-zero when it got no key of the requested types.
      () => ({ code: 1 }),
      {},
      'The controller offers no SSH host key Attraccess accepts (offered: DSS). Supported: Ed25519, ECDSA, RSA ≥ 2048 bits.',
    ],
    [
      'a controller with only a short RSA key and an unknown algorithm name',
      { kind: 'ssh', hostKeys: `ssh-rsa,x-${MARKER.toLowerCase()}@example.com` },
      servedOnly({ rsa: rsaLine }),
      { [rsaLine]: { bits: 1024, fingerprint: 'SHA256:shortRsaKey' } },
      'The controller offers no SSH host key Attraccess accepts (offered: other, RSA-1024). Supported: Ed25519, ECDSA, RSA ≥ 2048 bits.',
    ],
    [
      "a controller still on WAGO's placeholder key",
      { kind: 'ssh', hostKeys: 'ssh-ed25519' },
      servedOnly({ ed25519: ed25519Line }),
      { [ed25519Line]: { bits: 256, fingerprint: 'SHA256:K1WQBPX6U6ANQnylvrza5bAXetM7KtYn6qj/x0PvZhM' } },
      PLACEHOLDER_HOST_KEY_MESSAGE,
    ],
    [
      'a server without the OpenSSH client tools',
      { kind: 'ssh', hostKeys: 'ssh-ed25519' },
      () => ({ error: 'ENOENT' }),
      {},
      WAGO_SSH_FAILURE_MESSAGES['tools-missing'],
    ],
  ])('%s', async (_scenario, port22, keyscan, fingerprints, message) => {
    fakePort22(port22);
    fakeTools(keyscan, fingerprints);
    const context = { getMqttServerConfig: jest.fn().mockResolvedValue({}) } as unknown as PluginContext;
    const service = new WagoCommissioningService(context, {} as WagoService);
    const error = await service
      .create({ mqttServerId: 2, targetHost: host, name: 'Boiler room' })
      .then(() => null)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as Error).message).toBe(message);
    expect(JSON.stringify((error as ConflictException).getResponse())).not.toContain(MARKER);
    expect(JSON.stringify((error as ConflictException).getResponse()).toLowerCase()).not.toContain(
      MARKER.toLowerCase(),
    );
  });
});
