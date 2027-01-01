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
import { setupLock, WagoDeviceOperations } from '../runtime/device-operations';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import { generateManagementKey, restoreManagementKey } from '../runtime/managed/key';
import { WagoManagedRuntimeService } from '../runtime/managed/service';
import { openWagoStorage, type WagoCommissioningSessionRow, type WagoStorage } from '../storage';
import { isPrivateIpv4 } from '../../shared/private-address';
import { hardwareIdFor } from '../ssh/host-key-replacement';
import { isPlaceholderHostKey, scanHostKey } from '../ssh/host-identity';
import { auditSetup } from './audit';
import { checkController, registeredAt, type Checked, type CheckServices, type UnfinishedSetup } from './check';
import { findWagoControllers, searchRange } from './discovery';
import { setupError, setupFailure, SetupError } from './failure';
import { enteredLogins, openRoot, runOn } from './login';
import { SetupNotifier } from './notify';
import { isWagoController } from './recognise';
import { setupKeyOf, setupStep, setupView } from './records';
import { HEARTBEAT_MS, LEASE_MS, SetupRunner } from './runner';
import { blinkScript, installKeyScript } from './scripts';
import { closeUnfinishedSetups } from './upgrade';

const RESUME_MS = 30_000;
const REQUEST_LIMIT_MS = 10 * 60_000;
const BLINK_LIMIT_MS = 3 * 60_000;
/** A heartbeat this recent shows that a secured controller still runs. */
const RECENT_MS = 60_000;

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

  async discover(appHost: string | undefined, range: string | undefined): Promise<SetupDiscovery> {
    const serverId = (await this.wago.getSettings()).defaultMqttServerId;
    const server = serverId ? await this.context.getMqttServerConfig(serverId) : null;
    const search = await searchRange({ hosts: [appHost, server?.host], range });
    const addresses = await findWagoControllers(search.addresses);
    const controllers = await Promise.all(
      addresses.map(async (address) => ({
        address,
        registeredAs: await this.registeredWith(address),
      })),
    );
    return { controllers, rangeUnknown: search.unknown };
  }

  /** A registered controller is recognised by its host key too, for it may have got a new address. */
  private async registeredWith(address: string): Promise<string | null> {
    const key = await scanHostKey(address).catch(() => null);
    return registeredAt(this.services, address, key?.fingerprint);
  }

  /** False when the light cannot be driven; the setup works without it. */
  async blink(credentials: SetupCredentials): Promise<{ blinked: boolean }> {
    const { address } = credentials;
    try {
      if (!isPrivateIpv4(address) || !(await isWagoController(address))) return { blinked: false };
      // It changes nothing, so it holds no lock: "Continue" works while the light still blinks.
      const { open, setupKey } = await this.unfinished(address);
      const { fingerprint } = await scanHostKey(address);
      if (await registeredAt(this.services, address, fingerprint, open)) return { blinked: false };
      const signal = AbortSignal.timeout(BLINK_LIMIT_MS);
      // Access Attraccess kept is not used: it would have to open password login on the controller first.
      const login = await openRoot(
        { host: address, fingerprint, setupKey, passwords: enteredLogins(credentials) },
        this.managed,
        { signal, deadline: Date.now() + BLINK_LIMIT_MS, assertOwned: async () => signal.throwIfAborted() },
      );
      await runOn(login, blinkScript(), { timeoutMs: 60_000, signal });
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

  /** Runs `work` while no other request or setup touches the controller at this address, on any instance. */
  private async exclusive<T>(address: string, work: (guard: CommissioningOperationGuard) => Promise<T>): Promise<T> {
    const owner = randomUUID();
    const lock = setupLock(address);
    if (!(await this.operations.acquire(lock, owner, Date.now(), Date.now() + LEASE_MS)))
      throw new SetupError('controller-busy');
    const lost = new AbortController();
    const signal = AbortSignal.any([lost.signal, AbortSignal.timeout(REQUEST_LIMIT_MS)]);
    const heartbeat = setInterval(
      () =>
        void this.operations.renew(lock, owner, Date.now() + LEASE_MS).then(
          (kept) => kept || lost.abort(),
          () => undefined,
        ),
      HEARTBEAT_MS,
    );
    const assertOwned = async () => {
      signal.throwIfAborted();
      await this.operations.assertOwned(lock, owner);
    };
    try {
      return await work({ signal, deadline: Date.now() + REQUEST_LIMIT_MS, assertOwned });
    } finally {
      clearInterval(heartbeat);
      await this.operations.release(lock, owner);
    }
  }

  /** The earlier setup whose controller is not finished, and the key it may still accept. */
  private async unfinished(address: string): Promise<UnfinishedSetup> {
    const prior = await this.latest(address);
    if (prior?.state === 'running') throw new SetupError('controller-busy');
    // A stop that took everything back leaves an untouched controller: the next setup starts a record of its own.
    const finished = prior?.state === 'completed' || (prior?.state === 'stopped' && !prior.failure);
    const open = prior && !finished ? prior : null;
    return { open, setupKey: setupKeyOf(this.context, open) };
  }

  async check(credentials: SetupCredentials & { mqttServerId?: number }): Promise<SetupCheck> {
    const { address } = credentials;
    try {
      return await this.exclusive(address, async (guard) => {
        const checked = await checkController(
          this.services,
          address,
          enteredLogins(credentials),
          await this.unfinished(address),
          credentials.mqttServerId,
          guard,
        );
        return { ok: true, model: checked.model, firmware: checked.firmware };
      });
    } catch (error) {
      return this.rejected(address, error);
    }
  }

  /** Stores the checked setup as running: in its earlier record when it is the same controller, else in a new one. */
  private async record(
    request: SetupRequest,
    principal: PluginAuditPrincipal,
    checked: Checked,
    open: WagoCommissioningSessionRow | null,
  ): Promise<WagoCommissioningSessionRow> {
    const { commissioningSessions, managedAccess } = this.storage;
    const { fingerprint, label } = checked.key;
    const now = new Date().toISOString();
    // Only the controller itself accepts the temporary key, also when it shows another host key by now.
    const same = open && (open.hostKeyFingerprint === fingerprint || 'privateKey' in checked.login.auth) ? open : null;
    const known = checked.hardwareId ?? same?.hardwareId;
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
      setupKey:
        (setupKeyOf(this.context, same) && same?.setupKey) ||
        this.context.secrets.encrypt(generateManagementKey().privateKey),
      state: 'running' as const,
      progressStep: 'check',
      stepStartedAt: now,
      stopRequestedAt: null,
      failure: null,
      updatedAt: now,
    };
    // The record changed while the controller was checked: somebody stopped or retried it on another page.
    const claimed = (id: number, patch: Partial<Omit<WagoCommissioningSessionRow, 'id'>>) =>
      commissioningSessions.update({ id, state: open?.state, updatedAt: open?.updatedAt }, patch).then((count) => {
        if (!count) throw new SetupError('controller-busy');
      });
    if (same) {
      await claimed(same.id, values);
      // The attempt starts from the beginning, so access that an earlier one secured is only a way in.
      await managedAccess.update({ sessionId: same.id, state: 'managed' }, { state: 'recovery_required' });
      return this.load(same.id);
    }
    // Another controller answers at this address now: the earlier setup cannot go on here.
    if (open?.state === 'failed') await claimed(open.id, { state: 'stopped', updatedAt: now });
    return commissioningSessions.insert({ ...values, auditLog: '[]', createdAt: now });
  }

  /** A setup that failed after securing a controller that runs only has its last confirmation left. */
  private async continued(
    open: WagoCommissioningSessionRow,
    principal: PluginAuditPrincipal,
  ): Promise<WagoCommissioningSessionRow | null> {
    const access = await this.storage.managedAccess.get(open.id);
    if (setupStep(open.progressStep) !== 'connect' || access?.state !== 'managed' || !access.controllerId) return null;
    const controller = await this.storage.controllers.get(access.controllerId);
    if (controller?.trustState !== 'claimed') return null;
    if (!(await this.managed.live(controller.id, Date.now() - RECENT_MS))) return null;
    const changed = await this.storage.commissioningSessions.update(
      { id: open.id, state: 'failed', updatedAt: open.updatedAt },
      {
        state: 'running',
        failure: null,
        initiatingPrincipal: JSON.stringify(principal),
        updatedAt: new Date().toISOString(),
      },
    );
    if (!changed) throw new SetupError('controller-busy');
    return this.load(open.id);
  }

  /**
   * The controller answering at the address of a failed setup must be the one that was being set up. False when its
   * host key does not tell, because it still is WAGO's public one.
   */
  private async sameController(row: WagoCommissioningSessionRow): Promise<boolean> {
    const key = await scanHostKey(row.targetHost).catch((error) => {
      throw setupError(error, 'controller-unreachable');
    });
    const comparable = ![row.hostKeyFingerprint, key.fingerprint].some(isPlaceholderHostKey);
    if (comparable && key.fingerprint !== row.hostKeyFingerprint) throw new SetupError('controller-changed');
    return comparable;
  }

  /** Lets the temporary key in. From here on the setup needs no password. */
  private async installKey(saved: WagoCommissioningSessionRow, { login }: Checked, principal: PluginAuditPrincipal) {
    if ('privateKey' in login.auth) return;
    const { publicKey } = restoreManagementKey(this.context.secrets.decrypt(saved.setupKey ?? ''));
    await runOn(login, installKeyScript(publicKey)).catch(async (error) => {
      await this.storage.commissioningSessions.update(
        { id: saved.id, state: 'running', stopRequestedAt: null },
        {
          state: 'failed',
          failure: JSON.stringify(setupFailure(error, 'check')),
          updatedAt: new Date().toISOString(),
        },
      );
      await auditSetup(this.context, principal, saved.id, 'setup', 'failed');
      throw error;
    });
  }

  /**
   * Starts a setup, or continues the unfinished one for this address. The password is used in this request only:
   * from here on the setup logs in with a temporary key of its own.
   */
  async start(request: SetupRequest, principal: PluginAuditPrincipal, retried?: number): Promise<SetupStart> {
    const { address } = request;
    try {
      const row = await this.exclusive(address, async (guard) => {
        const unfinished = await this.unfinished(address);
        const { open } = unfinished;
        let logins = enteredLogins(request);
        if (retried !== undefined) {
          // A newer setup at this address belongs to another controller, or this one just ended on another page.
          if (open?.id !== retried)
            throw new SetupError(
              (await this.latest(address))?.id === retried ? 'controller-busy' : 'controller-changed',
            );
          const continued = await this.continued(open, principal);
          if (continued) {
            await auditSetup(this.context, principal, continued.id, 'setup', 'attempted');
            return continued;
          }
          // Then only a login of Attraccess's own proves it; any controller may have the factory login.
          if (!(await this.sameController(open)) && unfinished.setupKey) logins = [];
        }
        const checked = await checkController(
          this.services,
          address,
          logins,
          unfinished,
          request.mqttServerId,
          guard,
        ).catch((error) => {
          const unproven = !logins.length && error instanceof SetupError && error.code === 'password-refused';
          throw unproven ? new SetupError('controller-changed') : error;
        });
        await guard.assertOwned();
        const saved = await this.record(request, principal, checked, open);
        await auditSetup(this.context, principal, saved.id, 'setup', 'attempted');
        await this.installKey(saved, checked, principal);
        return saved;
      });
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
      id,
    );
    // The page follows the stored setup, so that is where the newest reason belongs.
    if (result.ok === false && result.failure.code !== 'controller-busy')
      await this.storage.commissioningSessions.update(
        { id, state: 'failed' },
        { failure: JSON.stringify(result.failure), updatedAt: new Date().toISOString() },
      );
    // A stop requested during the check could not start while the check held the controller.
    this.runner.launch(id);
    return result;
  }

  async stop(id: number, principal: PluginAuditPrincipal): Promise<SetupView> {
    const row = await this.load(id);
    if (row.state !== 'running' && row.state !== 'failed') return setupView(row);
    const now = new Date().toISOString();
    const requested = await this.storage.commissioningSessions.update(
      { id, state: { in: ['running', 'failed'] }, stopRequestedAt: null },
      { state: 'running', stopRequestedAt: now, initiatingPrincipal: JSON.stringify(principal), updatedAt: now },
    );
    // A second request must not interrupt the stop that is already running.
    if (requested) this.runner.interrupt(id);
    this.runner.launch(id);
    return this.get(id);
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
