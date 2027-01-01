/** Setting up a controller: find it, check it, start, follow and stop. */
import { Inject, Injectable, NotFoundException, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomBytes, randomUUID } from 'node:crypto';
import type {
  SetupCheck,
  SetupCredentials,
  SetupDiscovery,
  SetupFailure,
  SetupStart,
  SetupView,
} from '../../shared/setup';
import { WagoService } from '../controllers/service';
import { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';
import { WagoDeviceOperations } from '../runtime/device-operations';
import { generateManagementKey, restoreManagementKey } from '../runtime/managed/key';
import { WagoManagedRuntimeService } from '../runtime/managed/service';
import { openWagoStorage, type WagoCommissioningSessionRow, type WagoStorage } from '../storage';
import { hardwareIdFor } from '../ssh/host-key-replacement';
import { isPlaceholderHostKey, scanHostKey } from '../ssh/host-identity';
import { auditSetup } from './audit';
import { checkController, registeredAt, type Checked, type CheckServices } from './check';
import { findWagoControllers, searchRange } from './discovery';
import { setupError, setupFailure, SetupError } from './failure';
import { openRoot, runOn } from './login';
import { isPrivateIpv4 } from './model';
import { SetupNotifier } from './notify';
import { isWagoController } from './recognise';
import { ownLogins, setupView, updateSetup } from './records';
import { SetupRunner, setupLock } from './runner';
import { blinkScript, installKeyScript } from './scripts';
import { closeUnfinishedSetups } from './upgrade';

const RESUME_MS = 30_000;
const REQUEST_LIMIT_MS = 10 * 60_000;

export type SetupRequest = SetupCredentials & { name: string; mqttServerId?: number };

@Injectable()
export class WagoSetupService implements OnApplicationBootstrap, OnModuleDestroy {
  private storage!: WagoStorage;
  private runner!: SetupRunner;
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoManagedRuntimeService) private readonly managed: WagoManagedRuntimeService,
    @Inject(WagoRuntimeArtifactsService) private readonly artifacts: WagoRuntimeArtifactsService,
  ) {}

  private get services(): CheckServices {
    const { context, storage, managed, wago, artifacts } = this;
    return { context, storage, managed, wago, artifacts };
  }

  private get operations() {
    return new WagoDeviceOperations(this.storage.deviceOperations);
  }

  onApplicationBootstrap(): void {
    this.storage = openWagoStorage(this.context);
    this.runner = new SetupRunner(this.services, new SetupNotifier(this.context));
    const resume = () =>
      this.runner.resume().catch(() => this.context.logger.warn('WAGO setups could not be continued.'));
    void closeUnfinishedSetups(this.context, this.storage, this.wago)
      .catch(() => this.context.logger.warn('Unfinished WAGO setups could not be closed.'))
      .then(resume);
    this.timer = setInterval(() => void resume(), RESUME_MS).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.runner?.destroy();
  }

  /** What a request may do to a controller before the setup runs on its own. */
  private guard() {
    const deadline = Date.now() + REQUEST_LIMIT_MS;
    const signal = AbortSignal.timeout(REQUEST_LIMIT_MS);
    return { deadline, signal, assertOwned: async () => signal.throwIfAborted() };
  }

  async discover(appHost: string | undefined, range: string | undefined): Promise<SetupDiscovery> {
    const serverId = (await this.wago.getSettings()).defaultMqttServerId;
    const server = serverId ? await this.context.getMqttServerConfig(serverId) : null;
    const search = await searchRange({ hosts: [appHost, server?.host], range });
    const addresses = await findWagoControllers(search.addresses);
    const controllers = await Promise.all(
      addresses.map(async (address) => ({
        address,
        model: null,
        registeredAs: await registeredAt(this.services, address),
      })),
    );
    return { controllers, rangeUnknown: search.unknown };
  }

  /** False when the light cannot be driven; the setup works without it. */
  async blink(credentials: SetupCredentials): Promise<{ blinked: boolean }> {
    const { address } = credentials;
    try {
      if (!isPrivateIpv4(address) || !(await isWagoController(address))) return { blinked: false };
      const { fingerprint } = await scanHostKey(address);
      const own = await ownLogins(this.context, this.storage, address, fingerprint);
      const supplied = credentials.password
        ? { username: credentials.username?.trim() || 'root', password: credentials.password }
        : undefined;
      const login = await openRoot(
        { host: address, fingerprint, retained: own.retained, supplied },
        this.managed,
        this.guard(),
      );
      await runOn(login, blinkScript(), { timeoutMs: 60_000 });
      return { blinked: true };
    } catch (error) {
      this.context.logger.warn(`WAGO light at ${address} could not blink: ${setupError(error).code}`);
      return { blinked: false };
    }
  }

  private rejected(address: string, error: unknown): { ok: false; failure: SetupFailure } {
    const failure = setupFailure(error, 'check');
    this.context.logger.warn(
      `WAGO setup check failed: code=${failure.code} exit=${failure.exitCode ?? '-'} address=${address}`,
    );
    return { ok: false, failure };
  }

  private async latest(address: string): Promise<WagoCommissioningSessionRow | null> {
    return this.storage.commissioningSessions.findOne({
      where: { targetHost: address },
      orderBy: [{ field: 'id', direction: 'desc' }],
    });
  }

  /** Runs `work` while no other request or setup touches the controller at this address. */
  private async exclusive<T>(address: string, work: () => Promise<T>): Promise<T> {
    const owner = randomUUID();
    const lock = setupLock(address);
    if (!(await this.operations.acquire(lock, owner, Date.now(), Date.now() + REQUEST_LIMIT_MS)))
      throw new SetupError('controller-busy');
    try {
      return await work();
    } finally {
      await this.operations.release(lock, owner);
    }
  }

  /** The earlier setup whose controller is not finished, and the key it may still accept. */
  private async unfinished(address: string) {
    const prior = await this.latest(address);
    if (prior?.state === 'running') throw new SetupError('controller-busy');
    // A stop that took everything back leaves an untouched controller: the next setup starts a record of its own.
    const finished = prior?.state === 'completed' || (prior?.state === 'stopped' && !prior.failure);
    const open = prior && !finished ? prior : null;
    const setupKey = open?.setupKey ? this.context.secrets.decrypt(open.setupKey) : null;
    return { open, setupKey };
  }

  async check(credentials: SetupCredentials & { mqttServerId?: number }): Promise<SetupCheck> {
    const { address } = credentials;
    try {
      const { open, setupKey } = await this.unfinished(address);
      const name = open?.state === 'failed' ? null : await registeredAt(this.services, address);
      if (name) return { ...this.rejected(address, new SetupError('already-set-up')), name };
      return await this.exclusive(address, async () => {
        const checked = await checkController(
          this.services,
          { ...credentials, setupKey },
          credentials.mqttServerId,
          this.guard(),
        );
        return { ok: true, model: checked.model, firmware: checked.firmware };
      });
    } catch (error) {
      return this.rejected(address, error);
    }
  }

  private async record(
    request: SetupRequest,
    principal: PluginAuditPrincipal,
    checked: Checked,
    open: WagoCommissioningSessionRow | null,
  ): Promise<WagoCommissioningSessionRow> {
    const { fingerprint, label } = checked.key;
    const now = new Date().toISOString();
    const known = checked.hardwareId ?? (open && open.hostKeyFingerprint === fingerprint ? open.hardwareId : undefined);
    const values = {
      hardwareId:
        known ??
        (isPlaceholderHostKey(fingerprint) ? `cc100-${randomBytes(8).toString('hex')}` : hardwareIdFor(fingerprint)),
      mqttServerId: checked.broker.id,
      targetHost: request.address,
      hostKeyFingerprint: fingerprint,
      hostKeyType: label,
      controllerModel: checked.model,
      firmwareBaseline: checked.firmware,
      controllerName: request.name.trim(),
      initiatingPrincipal: JSON.stringify(principal),
      setupKey: open?.setupKey ?? this.context.secrets.encrypt(generateManagementKey().privateKey),
      state: 'running' as const,
      progressStep: 'check',
      stepStartedAt: now,
      stopRequestedAt: null,
      failure: null,
      updatedAt: now,
    };
    if (open) return updateSetup(this.storage, open.id, values);
    return this.storage.commissioningSessions.insert({ ...values, auditLog: '[]', createdAt: now });
  }

  /**
   * Starts a setup, or continues the unfinished one for this address. The password is used in this request only:
   * from here on the setup logs in with a temporary key of its own.
   */
  async start(request: SetupRequest, principal: PluginAuditPrincipal): Promise<SetupStart> {
    const { address } = request;
    try {
      const { open, setupKey } = await this.unfinished(address);
      // A setup that failed after securing the controller only has its last confirmation left.
      const access = open ? await this.storage.managedAccess.get(open.id) : null;
      if (open && access?.state === 'managed') {
        const row = await updateSetup(this.storage, open.id, { state: 'running', failure: null });
        this.runner.launch(row.id);
        return { ok: true, setup: setupView(row) };
      }
      const name = open?.state === 'failed' ? null : await registeredAt(this.services, address);
      if (name) return { ...this.rejected(address, new SetupError('already-set-up')), name };
      const row = await this.exclusive(address, async () => {
        const checked = await checkController(
          this.services,
          { ...request, setupKey },
          request.mqttServerId,
          this.guard(),
        );
        const saved = await this.record(request, principal, checked, open);
        const publicKey = restoreManagementKey(this.context.secrets.decrypt(saved.setupKey ?? '')).publicKey;
        if (!('privateKey' in checked.login.auth))
          await runOn(checked.login, installKeyScript(publicKey)).catch(async (error) => {
            await updateSetup(this.storage, saved.id, {
              state: 'failed',
              failure: JSON.stringify(setupFailure(error, 'check')),
            });
            throw error;
          });
        return saved;
      });
      await auditSetup(this.context, principal, row.id, 'setup', 'attempted');
      this.runner.launch(row.id);
      return { ok: true, setup: setupView(row) };
    } catch (error) {
      return this.rejected(address, error);
    }
  }

  private async load(id: number): Promise<WagoCommissioningSessionRow> {
    const row = await this.storage.commissioningSessions.get(id);
    if (!row) throw new NotFoundException('setup not found');
    return row;
  }

  async retry(id: number, principal: PluginAuditPrincipal): Promise<SetupStart> {
    const row = await this.load(id);
    if (row.state !== 'failed') return { ok: true, setup: setupView(row) };
    const result = await this.start(
      { address: row.targetHost, name: row.controllerName ?? row.targetHost, mqttServerId: row.mqttServerId },
      principal,
    );
    // The page follows the stored setup, so that is where the newest reason belongs.
    if (result.ok === false && result.failure.code !== 'controller-busy')
      await updateSetup(this.storage, id, { failure: JSON.stringify(result.failure) });
    return result;
  }

  async stop(id: number, principal: PluginAuditPrincipal): Promise<SetupView> {
    const row = await this.load(id);
    if (row.state !== 'running' && row.state !== 'failed') return setupView(row);
    const stopping = await updateSetup(this.storage, id, {
      state: 'running',
      stopRequestedAt: row.stopRequestedAt ?? new Date().toISOString(),
      initiatingPrincipal: JSON.stringify(principal),
    });
    this.runner.interrupt(id);
    this.runner.launch(id);
    return setupView(stopping);
  }

  async list(): Promise<SetupView[]> {
    const rows = await this.storage.commissioningSessions.find({
      where: { state: { in: ['running', 'failed'] } },
      orderBy: [{ field: 'id', direction: 'desc' }],
    });
    return Promise.all(rows.map((row) => this.view(row)));
  }

  /** A setup that failed before connecting may still belong to a registered controller. */
  private async view(row: WagoCommissioningSessionRow): Promise<SetupView> {
    const view = setupView(row);
    if (view.controllerId !== null) return view;
    const controller = await this.storage.controllers.findOne({ where: { hardwareId: row.hardwareId } });
    return { ...view, controllerId: controller?.id ?? null };
  }

  async get(id: number): Promise<SetupView> {
    return this.view(await this.load(id));
  }
}
