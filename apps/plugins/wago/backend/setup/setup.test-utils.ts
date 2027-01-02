/**
 * A CC100 that answers the setup's scripts, and the parts of the server the setup talks to. A spec mocks the transport
 * with it: `jest.mock('../ssh/session', async () => (await import('./setup.test-utils')).sessionMock())` and likewise
 * for `../ssh/host-identity` and `./recognise`.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { restoreManagementKey } from '../access/key';
import { fw31IdentityOutput } from '../fixtures/fw31-identity';
import type { ScriptOptions, SshTarget } from '../ssh/session';
import { createWagoTestStorage } from '../storage/testing';

export const ADDRESS = '10.99.0.7';
export const FINGERPRINT = `SHA256:${'B'.repeat(43)}`;
export const OPERATOR = { userId: 42, source: 'session' } as never;

export const controllerState = () => ({
  /** Root passwords the controller accepts; empty when only key logins work. */
  rootPasswords: ['wago'] as string[],
  keyInstalled: false,
  wago: true,
  fingerprint: FINGERPRINT,
  /** Password login is off and Attraccess's permanent key is installed. */
  secured: false,
  /** The public half of that permanent key; every other key login is the setup's temporary one. */
  permanentKey: '',
  /** The password Attraccess gave root, once it secured the controller. */
  recovery: 'recovery-fixture-secret',
  /** Every password the controller was sent. */
  passwordsSeen: [] as string[],
  /** A script containing this text fails once with this output. */
  failOn: null as { contains: string; output: string; exitCode: number } | null,
  identity: fw31IdentityOutput(),
  scripts: [] as string[],
  announces: true,
  live: true,
  unreachable: false,
});
export const controller = controllerState();
export const resetController = () => void Object.assign(controller, controllerState());

/** Null for the placeholder keys some specs store: no controller knows them. */
function publicHalf(privateKey: string): string | null {
  try {
    return restoreManagementKey(privateKey).publicKey;
  } catch {
    return null;
  }
}

async function runScript(target: SshTarget, script: string, _options: ScriptOptions): Promise<string> {
  const { WagoSshError } = await import('../ssh/ssh-errors');
  const { ControllerCommandError } = await import('../ssh/session');
  if (controller.unreachable) throw new WagoSshError('unreachable');
  if ('password' in target.auth) controller.passwordsSeen.push(target.auth.password);
  const permanent = 'privateKey' in target.auth && publicHalf(target.auth.privateKey) === controller.permanentKey;
  const allowed =
    'privateKey' in target.auth
      ? permanent
        ? controller.secured
        : controller.keyInstalled
      : controller.rootPasswords.includes(target.auth.password);
  if (!allowed) throw new WagoSshError('authentication');
  controller.scripts.push(script);
  const failure = controller.failOn;
  if (failure && script.includes(failure.contains)) {
    controller.failOn = null;
    throw new ControllerCommandError(failure.exitCode, failure.output);
  }
  if (script.includes('echo PASSWORD_LOGIN=false')) {
    controller.recovery = /^password='(.*)'$/m.exec(script)?.[1] ?? controller.recovery;
    controller.permanentKey = /^public_key='(.*)'$/m.exec(script)?.[1] ?? '';
    // Attraccess's own key replaces every other one, the setup's temporary key included (`scripts/harden.spec.ts`).
    Object.assign(controller, { secured: true, keyInstalled: false, rootPasswords: [] });
    return '';
  }
  if (script.includes('>> "$keys"')) controller.keyInstalled = true;
  else if (script.includes('/ attraccess-setup$/d')) controller.keyInstalled = false;
  // The reset turns password login on again and takes the permanent key away.
  if (script.includes('/ attraccess-access$/d') && controller.secured)
    Object.assign(controller, { secured: false, rootPasswords: [controller.recovery] });
  if (script.includes('| passwd root')) controller.rootPasswords = ['wago'];
  if (script.includes("printf 'IDENTITY")) return `IDENTITY\n${controller.identity}END_IDENTITY\n`;
  if (script.includes('uptime='))
    return `epoch=${Math.floor(Date.now() / 1000)}\nuptime=120.00\nboot=11111111-1111-4111-8111-111111111111\ntool=supported\n`;
  return '';
}

export const sessionMock = () => ({
  ...jest.requireActual<typeof import('../ssh/session')>('../ssh/session'),
  runScript: jest.fn(runScript),
});

/** The waits between two looks at the controller, shortened. */
export const sleepMock = () => ({ sleep: () => new Promise((resolve) => setTimeout(resolve, 5)) });

export const hostIdentityMock = () => ({
  ...jest.requireActual<typeof import('../ssh/host-identity')>('../ssh/host-identity'),
  scanHostKey: jest.fn(async () => ({ fingerprint: controller.fingerprint, label: 'ED25519', key: 'fixture' })),
  probeSshServer: jest.fn(async () => undefined),
});

export const recogniseMock = () => ({
  WAGO_WEB_PORTS: [443, 80],
  isWagoController: jest.fn(async () => controller.wago),
});

export function setupWorld() {
  const storage = createWagoTestStorage();
  const tables = storage.tables;
  const key = randomBytes(32);
  const secrets = {
    encrypt(value: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const sealed = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64');
    },
    decrypt(value: string) {
      const bytes = Buffer.from(value, 'base64');
      const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      cipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
    },
  };
  /** Everything that left the setup towards people or logs. */
  const output: unknown[] = [];
  const keep = () => jest.fn((...args: unknown[]) => void output.push(args));
  const broker = { id: 1, host: 'broker.fixture.invalid', port: 1883, useTls: false };
  const context = {
    storage: storage.storage,
    persistence: storage.persistence,
    secrets,
    logger: { log: keep(), warn: keep(), error: keep() },
    audit: { record: jest.fn(async (entry: unknown) => (output.push(entry), { status: 'recorded' })) },
    notifications: { dispatch: jest.fn(async (message: unknown) => void output.push(message)) },
    hostData: { users: { getLocales: jest.fn(async () => new Map([[42, 'de']])) } },
    getMqttServerConfig: jest.fn(async () => broker),
    getMqttCredentialProvisioning: jest.fn(() => ({ availableProviders: async () => [{ providerId: 'fixture' }] })),
  };
  const credentials = { password: 'mqtt-fixture-secret', claimSecret: 'claim-fixture-secret' };
  let enrollments = 0;
  const wago = {
    getSettings: jest.fn(async () => ({ defaultMqttServerId: 1 })),
    createEnrollment: jest.fn(async (hardwareId: string, mqttServerId: number) => {
      const enrollmentId = ++enrollments;
      if (controller.announces) {
        const existing = await tables.controllers.findOne({ where: { hardwareId } });
        const now = new Date().toISOString();
        const announced = { enrollmentId, mqttServerId, trustState: 'untrusted' as const, updatedAt: now };
        if (existing) await tables.controllers.update({ id: existing.id }, announced);
        else
          await tables.controllers.insert({
            ...announced,
            hardwareId,
            pairingCodeHash: 'fixture',
            protocolVersion: '1.0.0',
            runtimeVersion: '0.1.0',
            capabilities: '[]',
            lastSeenAt: now,
            createdAt: now,
          } as never);
      }
      return {
        id: enrollmentId,
        username: 'fixture-enrollment',
        ...credentials,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      };
    }),
    revokeEnrollmentById: jest.fn(async () => undefined),
    claim: jest.fn(async (id: number, name: string) => {
      await tables.controllers.update({ id }, { name, trustState: 'claimed' });
    }),
    releaseRegistration: jest.fn(async (id: number) => {
      await tables.controllers.update({ id }, { trustState: 'untrusted' });
      return true;
    }),
    refreshNetworkConnection: jest.fn(async () => undefined),
    remove: jest.fn(async (id: number) => {
      await tables.controllers.delete({ id });
      return [];
    }),
    values: { reportedSince: jest.fn((_controllerId: number, _since: number) => controller.live) },
  };
  // Loaded here: at the top it would pull in the modules that `jest.mock` builds from this file.
  const { WagoAccessService } = jest.requireActual<typeof import('../access/access')>('../access/access');
  const access = new WagoAccessService(context as never);
  const harden = jest.spyOn(access, 'harden');
  const release = {
    digest: 'c'.repeat(64),
    bytes: 1024,
    image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${'a'.repeat(64)}`,
  };
  const artifacts = {
    current: jest.fn(async () => release),
    acquire: jest.fn(async () => {
      const directory = await mkdtemp(join(tmpdir(), 'wago-setup-test-'));
      const path = join(directory, 'bundle.tar');
      await writeFile(path, 'fixture');
      return { ...release, directory, path };
    }),
  };
  return { storage, tables, context, wago, access, harden, artifacts, output, credentials };
}

export type SetupWorld = ReturnType<typeof setupWorld>;
