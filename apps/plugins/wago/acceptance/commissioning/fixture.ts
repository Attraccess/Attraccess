import { announceController } from '../../backend/rows.test-utils';
import { createWagoTestStorage } from '../../backend/storage/testing';
import 'reflect-metadata';
import { createCipheriv, createDecipheriv, generateKeyPairSync, randomBytes } from 'node:crypto';
import { managementKeyCommand } from '../../backend/management/shell';
import type { ManagementRecord } from '../../backend/management/model';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import * as processes from 'node:child_process';
import * as net from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { DualAuthGuard, type PluginContext } from '@attraccess/plugins-backend-sdk';
import type { Request, Response, NextFunction } from 'express';
import { WagoRuntimeArtifactCatalog } from '../../backend/runtime/artifacts/catalog';
import { WagoRuntimeArtifactsService } from '../../backend/runtime/artifacts/service';
import { WagoArtifactsController } from '../../backend/runtime/artifacts/controller';
import { WagoControllerApi } from '../../backend/controllers/controller';
import { WagoNetworkChangeService } from '../../backend/network/service';
import { WagoCommissioningService } from '../../backend/commissioning/service';
import { WagoCredentialRotationService } from '../../backend/credentials/service';
import { WAGO_PRESETS } from '../../backend/configuration/model';
import { fw31IdentityOutput } from '../../backend/fixtures/fw31-identity';
import type { WagoController } from '../../backend/controllers/entity';
import { WagoService } from '../../backend/controllers/service';
import { MANAGEMENT_INSPECTION_COMMAND } from '../../backend/management/inspection';
import { CLOCK_INSPECTION_SCRIPT } from '../../backend/commissioning/delivery/clock';
import { releaseFixture } from './release-fixture';

export async function commissioningFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'wago-commissioning-acceptance-'));
  const releases = releaseFixture();
  const hostPublicKey = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const sshField = (bytes: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  const hostKey = Buffer.concat([sshField(Buffer.from('ssh-ed25519')), sshField(hostPublicKey)]).toString('base64');
  const first = releases.release('0.1.0');
  const second = releases.release('0.2.0');
  const catalog = new WagoRuntimeArtifactCatalog(join(directory, 'catalog'));
  const storage = createWagoTestStorage();
  let app: INestApplication | undefined;
  let spawn: jest.SpyInstance | undefined;
  let sshProbe: jest.SpyInstance | undefined;
  async function close() {
    try {
      await app?.close();
    } finally {
      try {
        await catalog.onModuleDestroy();
      } finally {
        spawn?.mockRestore();
        sshProbe?.mockRestore();
        await rm(directory, { recursive: true, force: true });
      }
    }
  }
  try {
    await catalog.import({ bundle: Readable.from([first.bundle]), checksum: Readable.from([first.checksum]) });
    const fingerprint = `SHA256:${'A'.repeat(43)}`;
    const processesSeen: string[] = [];
    // Fail closed before any OS process can reach SSH, hardware, or a shared broker.
    spawn = jest.spyOn(jest.requireActual<typeof processes>('node:child_process'), 'spawn').mockImplementation(((
      command: string,
    ) => {
      processesSeen.push(command);
      if (!['ssh-keyscan', 'ssh-keygen'].includes(command)) throw new Error(`Forbidden fixture process: ${command}`);
      const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        kill: jest.fn(),
        stdin: Object.assign(new EventEmitter(), { end: jest.fn() }),
      });
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          command === 'ssh-keyscan' ? `10.99.0.7 ssh-ed25519 ${hostKey}\n` : `256 ${fingerprint} fixture\n`,
        );
        child.emit('close', 0);
      });
      return child;
    }) as unknown as typeof processes.spawn);
    // The create step's port-22 probe: an SSH server that sends its banner and closes, so no socket leaves the test.
    const actualNet = jest.requireActual<typeof net>('node:net');
    const actualConnect = actualNet.connect.bind(actualNet);
    sshProbe = jest.spyOn(actualNet, 'connect').mockImplementation(((...args: Parameters<typeof net.connect>) => {
      const options: unknown = args[0];
      if (typeof options !== 'object' || options === null || (options as { port?: unknown }).port !== 22)
        return actualConnect(...args);
      const socket = Object.assign(new EventEmitter(), { write: jest.fn(), destroy: jest.fn() });
      queueMicrotask(() => {
        socket.emit('connect');
        socket.emit('data', Buffer.from('SSH-2.0-fixture\r\n'));
        socket.emit('close');
      });
      return socket;
    }) as unknown as typeof net.connect);
    let discovery: ((controller: WagoController) => Promise<void>) | undefined;
    const wago = {
      registerCommissioningDiscoveryHandler: (handler: typeof discovery) => {
        discovery = handler;
      },
      list: () => storage.tables.controllers.find(),
      getSettings: async () => ({ defaultMqttServerId: 1 }),
      // The full-page configuration workspace (post-modal era) loads draft,
      // baseline and preset data before it enables channel editing.
      getDraft: jest.fn(async () => null),
      getConfigurationBaseline: jest.fn(async () => null),
      presets: jest.fn(() => WAGO_PRESETS),
      createEnrollment: jest.fn(async () => ({
        id: 7,
        username: 'fixture-enrollment',
        password: 'fixture-bootstrap',
        claimSecret: 'fixture-claim',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      })),
      revokeEnrollmentById: jest.fn(async () => undefined),
      claim: jest.fn(async (id: number) => {
        await storage.tables.controllers.update({ id }, { trustState: 'claimed' });
      }),
      isClaimLocked: () => false,
    };
    const encryptionKey = randomBytes(32);
    const secrets = {
      encrypt(value: string) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
        const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
        return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
      },
      decrypt(value: string) {
        const bytes = Buffer.from(value, 'base64');
        const cipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12));
        cipher.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
      },
    };
    const context = {
      storage: storage.storage,
      persistence: storage.persistence,
      secrets,
      logger: { log: jest.fn(), warn: jest.fn() },
      // Audit persistence belongs to the separate audit acceptance owner.
      audit: { record: jest.fn(async () => ({ status: 'recorded' })) },
      getMqttServerConfig: async () => ({ host: 'broker.fixture.invalid', port: 8883, useTls: true }),
      getMqttCredentialProvisioning: () => ({ availableProviders: async () => [{ providerId: 'fixture' }] }),
    } as unknown as PluginContext;
    const service = new WagoCommissioningService(context, wago as unknown as WagoService, catalog);
    const transport = {
      failDelivery: true,
      failRecovery: true,
      copies: [] as string[],
      recoveryCalls: 0,
      platformCalls: 0,
      managementCalls: 0,
      managementMutations: 0,
      failManagementRecovery: true,
    };
    service['inspect'] = async () => ({
      firmware: fw31IdentityOutput(),
      codesys: 'inactive',
    });
    service['sudoRunScript'] = async (_host, _fingerprint, _credential, script) => {
      if (script === CLOCK_INSPECTION_SCRIPT) {
        // Sample at invocation time so the real clock gate verifies fresh, aligned UTC.
        return `epoch=${Math.floor(Date.now() / 1000)}\nuptime=120.00\nboot=11111111-1111-4111-8111-111111111111\ntool=supported\n`;
      }
      if (script.includes('version=1') && script.includes('platform=')) {
        transport.platformCalls++;
        return 'version=1\nplatform=supported\nhardware=accessible\nexclusivity=clear\ndocker=running\nconfigDocker=present\nprovision=prepare-controller\nqualification=software-supported\n';
      }
      if (script.includes('rollback retained')) {
        transport.recoveryCalls++;
        if (transport.failRecovery) throw new Error('Fixture snapshot temporarily unavailable');
      }
      return '';
    };
    service['run'] = async (_host, _fingerprint, _credential, command) => {
      if (command !== MANAGEMENT_INSPECTION_COMMAND) {
        const row = await storage.tables.management.get(91058);
        if (!row?.metadataJson) throw new Error('Missing durable management metadata');
        const record: ManagementRecord = JSON.parse(row.metadataJson);
        const tx = record.transaction;
        if (!tx) throw new Error('Missing durable management transaction');
        const prepare = managementKeyCommand('prepare', tx.id);
        const rollback = managementKeyCommand('rollback', tx.id);
        if (command !== prepare && command !== rollback) throw new Error('Unexpected fixture management command');
        transport.managementMutations++;
        if (command === prepare || transport.failManagementRecovery)
          throw new Error('Fixture management connection interrupted');
        return 'OK\n';
      }
      transport.managementCalls++;
      return 'BEGIN=1\nMODEL=cc100\nFW=31\nUID=10001\nSSH=openssh\nCONTROL=sysv\nSOCKETS=tcp\nSOCKETS=tcp6\nSOCKETS=udp\nSOCKETS=udp6\nPORT=0016\nPORT=01BB\nEND=1\n';
    };
    service['copyTo'] = async (_host, _fingerprint, _credential, source, _script, progress) => {
      const bytes = await readFile(source);
      transport.copies.push(bytes.toString('base64'));
      progress(40);
      if (transport.failDelivery) throw new Error('Fixture delivery interrupted');
    };
    await service.onApplicationBootstrap();
    const module = await Test.createTestingModule({
      controllers: [WagoArtifactsController, WagoControllerApi],
      providers: [
        { provide: WagoRuntimeArtifactsService, useValue: catalog },
        { provide: WagoCommissioningService, useValue: service },
        { provide: WagoService, useValue: wago },
        { provide: Symbol.for('attraccess.plugin.context'), useValue: context },
        WagoCredentialRotationService,
        // These scenarios never rotate through a network change.
        { provide: WagoNetworkChangeService, useValue: {} },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, {
        user: { id: 42, effectivePermissions: new Set(['resources.update']) },
      });
      next();
    });
    async function discover() {
      const session = await storage.tables.commissioningSessions.get(1);
      if (!session) throw new Error('The fixture commissioning session is missing');
      const now = new Date().toISOString();
      if (session.enrollmentId === null) throw new Error('The fixture commissioning session has no enrollment');
      const controller = await announceController(storage.tables, {
        id: 91058,
        hardwareId: session.hardwareId,
        name: session.controllerName,
        mqttServerId: 1,
        enrollmentId: session.enrollmentId,
        pairingCodeHash: 'fixture',
        lastSeenAt: now,
        lastHeartbeatAt: now,
        createdAt: now,
        updatedAt: now,
      });
      if (!discovery) throw new Error('Discovery transport was not registered');
      await discovery(controller);
    }
    app.use('/fixture', async (req: Request, res: Response) => {
      try {
        if (req.method !== 'POST') return res.sendStatus(405);
        if (req.path === '/reset') {
          await catalog.onModuleDestroy();
          await rm(join(directory, 'catalog'), { recursive: true, force: true });
          await catalog.import({ bundle: Readable.from([first.bundle]), checksum: Readable.from([first.checksum]) });
          storage.reset();
          transport.failDelivery = true;
          transport.failRecovery = true;
          transport.failManagementRecovery = true;
          transport.managementMutations = 0;
          transport.copies = [];
        } else if (req.path === '/allow-recovery') transport.failRecovery = false;
        else if (req.path === '/allow-management-recovery') transport.failManagementRecovery = false;
        else if (req.path === '/allow-delivery') transport.failDelivery = false;
        else if (req.path === '/discover') await discover();
        else return res.sendStatus(404);
        return res.json({ fixture: true });
      } catch {
        return res.sendStatus(500);
      }
    });
    await app.listen(0, '127.0.0.1');
    return {
      app,
      url: await app.getUrl(),
      directory,
      catalog,
      service,
      storage,
      transport,
      first,
      second,
      fingerprint,
      discover,
      processesSeen,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
