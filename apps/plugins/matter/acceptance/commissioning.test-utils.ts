// Shared set-up of the acceptance tests with devices: the real Matter sidecar, the plugin in a Nest host that attaches
// its storage to it and creates the fabric, virtual devices and a second controller. Everything runs over loopback
// mDNS with random credentials and its own ports and directories, so the specs are parallel-safe. The setup codes only
// ever travel in request bodies.
import type { PluginBleContext } from '@attraccess/plugins-backend-sdk';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { TEST_TOKEN } from '../../../matter-sidecar/src/testing/config';
import { freeUdpPort } from '../../../matter-sidecar/src/testing/ports';
import { startSecondController, type SecondController } from '../../../matter-sidecar/src/testing/second-controller';
import {
  startVirtualDevice,
  useLoopbackMdns,
  type VirtualDevice,
} from '../../../matter-sidecar/src/testing/virtual-device';
import { matterStorage } from '../backend/plugin-storage/access';
import { MATTER_TABLES } from '../backend/plugin-storage/tables';
import { MatterStorageService } from '../backend/storage/service';
import { bootHost, type Host } from './host.test-utils';
import { freeTcpPort, startRig, type SidecarOptions, type SidecarRig } from './sidecar.test-utils';

/** A user who may commission, share and remove, but not manage the plugin. */
export const COMMISSIONER = { 'x-test-permissions': 'matter.devices.read,matter.devices.commission' };
/** The same user with `matter.devices.manage`: may also use the attestation override and write names. */
export const OPERATOR = {
  'x-test-permissions': 'matter.devices.read,matter.devices.commission,matter.devices.manage',
};
export const ADMIN_ONLY = { 'x-test-permissions': 'matter.devices.read,matter.devices.manage' };

export const TEST_PAA = { commissioning: { trustTestPaa: true } };

export async function until<T>(
  probe: () => T | Promise<T>,
  timeoutMs = 30_000,
  describe = 'condition',
): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value as NonNullable<T>;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${describe}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;

export type Stack = {
  host: Host;
  rig: SidecarRig;
  port: number;
  api(): ReturnType<typeof request>;
  /** The fabric the plugin created. */
  fabricId: string;
  /** Closes the plugin host. Its database and the audit log stay. */
  stopPlugin(): Promise<void>;
  /** Boots the plugin again on the same database and waits until its storage is attached. */
  startPlugin(): Promise<void>;
  restartPlugin(): Promise<void>;
  /** Stops the sidecar and waits until the plugin noticed. */
  stopSidecar(): Promise<void>;
  /** Starts a new, empty sidecar on the same port and waits until the plugin attached its storage to it. */
  startSidecar(options?: SidecarOptions): Promise<void>;
};

export const storageState = (host: Host) => host.app.get(MatterStorageService).status().state;

/** Resolves once the plugin is connected and its storage is attached. */
export async function attached(host: Host, timeoutMs = 90_000): Promise<void> {
  await until(
    () => host.service.connection.status().state === 'connected' && storageState(host) === 'attached',
    timeoutMs,
    'the attached storage',
  );
}

/** The retries of the sidecar connection are jittered up to 60 s; pinned, one is at most 3 s away. */
export const fastReconnect = (host: Host) => void Reflect.set(host.service.connection, 'random', () => 0.05);

export async function connect(host: Host, port: number): Promise<void> {
  fastReconnect(host);
  await request(host.app.getHttpServer())
    .put('/api/matter/connection')
    .set(ADMIN_ONLY)
    .send({ url: `http://127.0.0.1:${port}`, credential: TEST_TOKEN })
    .expect(200);
}

/** Everything a spec needs to clean up, in one place. */
export class Cleanup {
  private readonly stoppers: (() => Promise<unknown>)[] = [];
  private readonly directories: string[] = [];

  tmp(): string {
    const directory = mkdtempSync(join(tmpdir(), 'matter-e2e-'));
    this.directories.push(directory);
    return directory;
  }

  add(stop: () => Promise<unknown>): void {
    this.stoppers.push(stop);
  }

  async device(): Promise<VirtualDevice> {
    const started = await startVirtualDevice(this.tmp(), await freeUdpPort());
    this.add(() => started.stop());
    return started;
  }

  async second(): Promise<SecondController> {
    const started = await startSecondController();
    this.add(() => started.stop());
    return started;
  }

  async all(): Promise<void> {
    for (const stop of this.stoppers.splice(0).reverse()) await stop().catch(() => undefined);
    for (const directory of this.directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  }

  /** The plugin host attached to a real sidecar, with the fabric created through the plugin. */
  async stack(options: SidecarOptions = {}, hostOptions: { ble?: PluginBleContext } = {}): Promise<Stack> {
    const port = await freeTcpPort();
    let rig = await startRig(port, options);
    let host = await bootHost(hostOptions);
    const stack: Stack = {
      get host() {
        return host;
      },
      get rig() {
        return rig;
      },
      port,
      fabricId: '',
      api: () => request(host.app.getHttpServer()),
      async stopPlugin() {
        await host.close();
      },
      async startPlugin() {
        const { storage, auditLog } = host;
        host = await bootHost({ ...hostOptions, storage, auditLog });
        fastReconnect(host);
        await attached(host);
      },
      async restartPlugin() {
        await stack.stopPlugin();
        await stack.startPlugin();
      },
      async stopSidecar() {
        await rig.stop();
        // Only a lost connection, once seen, makes the next `connected` one with the new sidecar.
        await until(() => host.service.connection.status().state !== 'connected', 30_000, 'the lost connection');
      },
      async startSidecar(next = options) {
        rig = await startRig(port, next);
        await attached(host);
      },
    };
    this.add(async () => {
      await host.close().catch(() => undefined);
      await rig.stop();
    });
    await connect(host, port);
    await attached(host);
    const created = await stack.api().post('/api/matter/fabric/create').set(ADMIN_ONLY).send({}).expect(200);
    stack.fabricId = created.body.fabric.fabricId;
    return stack;
  }
}

/** Starts a session through the plugin API. */
export const startSession = (stack: Stack, code: string, headers = COMMISSIONER, extra: Json = {}) =>
  stack
    .api()
    .post('/api/matter/commissioning/sessions')
    .set(headers)
    .send({ setupCode: code, ...extra });

export const sessionOf = async (stack: Stack, id: string, headers = COMMISSIONER): Promise<Json> =>
  (await stack.api().get(`/api/matter/commissioning/sessions/${id}`).set(headers).expect(200)).body;

/** Polls a session until it left `pending`/`running`. */
export async function settle(stack: Stack, id: string, headers = COMMISSIONER, timeoutMs = 150_000): Promise<Json> {
  return until(
    async () => {
      const view = await sessionOf(stack, id, headers);
      return view.state === 'pending' || view.state === 'running' ? null : view;
    },
    timeoutMs,
    `session ${id} to finish`,
  );
}

/** Starts a session and waits for its end. */
export async function commission(stack: Stack, code: string, headers = COMMISSIONER, extra: Json = {}): Promise<Json> {
  const started = await startSession(stack, code, headers, extra);
  if (started.status !== 201) throw new Error(`start refused: ${started.status} ${JSON.stringify(started.body)}`);
  return settle(stack, started.body.id, headers);
}

/** Commissions and expects success; returns the session. */
export async function commissioned(stack: Stack, code: string): Promise<Json> {
  const session = await commission(stack, code);
  if (session.state !== 'succeeded') throw new Error(`commissioning failed: ${JSON.stringify(session)}`);
  return session;
}

export const nodeList = async (stack: Stack): Promise<Json[]> =>
  (await stack.api().get('/api/matter/nodes').set(OPERATOR).expect(200)).body.nodes;

export const nodeDetail = async (stack: Stack, nodeId: string): Promise<Json> =>
  (await stack.api().get(`/api/matter/nodes/${nodeId}`).set(OPERATOR).expect(200)).body;

export const reachable = (stack: Stack, nodeId: string): Promise<Json> =>
  until(
    async () => {
      const detail = await nodeDetail(stack, nodeId);
      return detail.health.state === 'reachable' ? detail : null;
    },
    60_000,
    `node ${nodeId} to be reachable`,
  );

export const history = async (stack: Stack, nodeId: string, query = ''): Promise<Json> =>
  (await stack.api().get(`/api/matter/nodes/${nodeId}/history${query}`).set(OPERATOR).expect(200)).body;

export const auditActions = (stack: Stack): string[] => stack.host.auditLog.entries.map((entry) => entry.action);

/** Every row of every plugin table, the audit records, the plugin and sidecar log lines and the events, as one string. */
export async function everythingStored(stack: Stack): Promise<string> {
  const tables = matterStorage(stack.host.context).tables as unknown as Record<
    string,
    { find(): Promise<Record<string, unknown>[]> }
  >;
  const rows: Record<string, unknown> = {};
  for (const name of Object.keys(MATTER_TABLES)) rows[name] = await tables[name].find();
  return JSON.stringify({
    rows,
    audit: stack.host.auditLog.entries,
    pluginLogs: stack.host.logs,
    sidecarLogs: stack.rig.logs,
    events: stack.rig.events,
  });
}

export function expectNoSecrets(everything: string, device: VirtualDevice, extra: string[] = []): void {
  for (const secret of [...Object.values(device.codes), ...extra]) expect(everything).not.toContain(secret);
  expect(everything).not.toMatch(/MT:[A-Z0-9.-]{10,}/);
  expect(everything).not.toContain(String(device.passcode).padStart(8, '0'));
}

export function loopbackMdns(): { start(): void; stop(): void } {
  let restore: (() => void) | undefined;
  return {
    start: () => (restore = useLoopbackMdns()),
    stop: () => restore?.(),
  };
}
