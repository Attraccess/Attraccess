/**
 * Updates and connection changes. Both are one "switch the runtime, or go back" operation that the controller carries
 * out on its own (`scripts/switch.sh`); this service starts it and records how it ended.
 */
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { ControllerManagement, LeftoverLogin, SoftwareFailureReason } from '../../shared/management';
import { isReady, WagoAccessService } from '../access/access';
import type { WagoController } from '../controllers/entity';
import { STALE_AFTER_MS } from '../controllers/presence';
import { controllerMqttIdentity } from '../controllers/removal';
import { WagoService } from '../controllers/service';
import { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';
import { BUSY, setupLock, withControllerLock, type ControllerLock } from '../runtime/device-operations';
import { wagoRuntimeBootScript } from '../runtime/boot';
import { assertCommissioningBroker } from '../setup/broker-check';
import { releaseProfile } from '../setup/check';
import { storedPrincipal } from '../setup/audit';
import { ControllerCommandError, runScript, type ScriptOptions, type SshTarget } from '../ssh/session';
import { WagoSshError } from '../ssh/ssh-errors';
import { openWagoStorage, type WagoControllerChangeRow, type WagoManagedAccessRow } from '../storage';
import {
  launchSwitchScript,
  parseSwitchStatus,
  prepareSwitchScript,
  stageScript,
  switchStatusScript,
  type RuntimeBundle,
  type SwitchStatus,
} from './device-scripts';
import { connectionInput, provisionConnection, sharesLogins } from './connection';
import type { ChangeKind, ConnectionChangeRecord, UpdateChange } from './model';

const SCAN_EVERY_MS = 30_000;
const POLL_EVERY_MS = 5_000;
/** The controller goes back by itself after five minutes without a report; this leaves room for the restore. */
const FOLLOW_MS = 12 * 60_000;
const OPERATION_MS = 60 * 60_000;
const UPDATES_AT_ONCE = 2;
const SETUP_AGAIN = 'Set the controller up again first.';
const BUSY_MESSAGE = 'Another operation is running on this controller. Try again when it finishes.';

interface Target {
  controller: WagoController;
  access: WagoManagedAccessRow;
}

/** Runs while the controller is locked, after the request that started it was answered. */
type Follow = (lock: ControllerLock) => Promise<void>;

const REASONS: SoftwareFailureReason[] = ['prepare', 'start-failed', 'not-reported', 'interrupted', 'unconfirmed'];

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });

@Injectable()
export class WagoChangeService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly active = new Set<number>();
  private readonly updating = new Set<number>();
  private readonly shutdown = new AbortController();
  /** How long to wait between two looks at a switching controller. */
  pollEveryMs = POLL_EVERY_MS;
  followMs = FOLLOW_MS;

  constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoAccessService) private readonly access: WagoAccessService,
    @Inject(WagoRuntimeArtifactsService) private readonly artifacts: WagoRuntimeArtifactsService,
  ) {}

  private get storage() {
    return openWagoStorage(this.context);
  }

  onApplicationBootstrap(): void {
    const scan = () => this.scan().catch(() => this.context.logger.warn('WAGO updates could not be checked.'));
    this.timer = setInterval(() => void scan(), SCAN_EVERY_MS).unref();
    void scan();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.shutdown.abort();
  }

  // Reading

  async management(controllerId: number): Promise<ControllerManagement> {
    const controller = await this.storage.controllers.get(controllerId);
    if (!controller) throw new NotFoundException('controller not found');
    const access = await this.access.latest(controllerId);
    const setup = access ? await this.storage.commissioningSessions.get(access.sessionId) : null;
    const desired = await this.desiredVersion();
    const update = await this.read<UpdateChange>(controllerId, 'update');
    const connection = await this.read<ConnectionChangeRecord>(controllerId, 'connection');
    const running = controller.runtimeVersion || null;
    // A failure is history once the controller runs the version anyway.
    const failed = update?.row.state === 'failed' && update.value.to !== running ? update.value : null;
    const updating = update?.row.state === 'running' ? update.value : null;
    return {
      access: isReady(access) ? 'ready' : 'setup-required',
      address: access?.host ?? setup?.targetHost ?? null,
      mqttServerId: controller.mqttServerId ?? null,
      firmware: setup?.firmwareBaseline || null,
      model: controller.controllerModel ?? null,
      software: {
        running,
        desired,
        state: updating ? 'updating' : failed ? 'failed' : running && running === desired ? 'current' : 'unknown',
        from: updating?.from ?? failed?.from ?? null,
        to: updating?.to ?? failed?.to ?? null,
        failure: failed?.failure ?? null,
      },
      connection: {
        state: connection?.row.state === 'running' ? 'changing' : connection ? 'failed' : 'idle',
        failure: connection?.row.state === 'failed' ? (connection.value.failure ?? null) : null,
        leftoverLogins: await this.leftoverLogins(controller),
      },
    };
  }

  private async leftoverLogins({ id, hardwareId, mqttServerId }: WagoController): Promise<LeftoverLogin[]> {
    const rows = await this.storage.mqttCredentialRetirements.find({ where: { controllerId: id } });
    return Promise.all(
      rows
        .filter((row) => row.mqttServerId !== mqttServerId)
        .map(async (row) => ({
          server: await this.serverName(row.mqttServerId),
          username: controllerMqttIdentity(hardwareId),
        })),
    );
  }

  private async serverName(mqttServerId: number): Promise<string> {
    const server = await this.context.getMqttServerConfig(mqttServerId).catch(() => null);
    return server?.name ?? `#${mqttServerId}`;
  }

  private async desiredVersion(): Promise<string | null> {
    const release = await this.artifacts.current().catch(() => null);
    return release && 'manifest' in release
      ? (release as { manifest: { runtimeVersion: string } }).manifest.runtimeVersion
      : null;
  }

  // Records

  private async read<T>(
    controllerId: number,
    kind: ChangeKind,
  ): Promise<{ row: WagoControllerChangeRow; value: T } | null> {
    const row = await this.storage.controllerChanges.findOne({ where: { controllerId, kind } });
    return row && { row, value: JSON.parse(row.metadata) as T };
  }

  private async write(
    controllerId: number,
    kind: ChangeKind,
    state: 'running' | 'failed',
    value: UpdateChange | ConnectionChangeRecord,
  ): Promise<void> {
    await this.storage.controllerChanges.upsert(
      { controllerId, kind, state, metadata: JSON.stringify(value), updatedAt: new Date().toISOString() },
      { conflictOn: ['controllerId', 'kind'], update: ['state', 'metadata', 'updatedAt'] },
    );
  }

  private async forget(controllerId: number, kind: ChangeKind): Promise<void> {
    await this.storage.controllerChanges.delete({ controllerId, kind });
  }

  private async audit(
    controllerId: number,
    action: 'wago.runtime_update' | 'wago.network_change',
    { token, principal }: { token: string; principal: PluginAuditPrincipal | null },
    outcome: 'attempted' | 'succeeded' | 'failed',
    details: Record<string, string> = {},
  ): Promise<boolean> {
    if (!principal) return false;
    const receipt = await this.context.audit.record({
      action,
      // One operation, whatever restarts happen while it runs.
      operationId: `${token.slice(0, 8)}-${token.slice(8, 12)}-4${token.slice(13, 16)}-8${token.slice(17, 20)}-${token.slice(20)}`,
      principal,
      outcome,
      subject: { type: 'wago.controller', id: controllerId },
      details,
    });
    return receipt.status === 'recorded';
  }

  // Locking

  private async target(controllerId: number): Promise<Target> {
    const controller = await this.storage.controllers.get(controllerId);
    if (!controller || controller.trustState !== 'claimed') throw new NotFoundException('controller not found');
    const access = await this.access.latest(controllerId);
    if (!isReady(access)) throw new ConflictException(SETUP_AGAIN);
    if (await this.storage.commissioningSessions.count({ hardwareId: controller.hardwareId, state: 'running' }))
      throw new ConflictException('This controller is being set up. Try again after the setup finishes.');
    return { controller, access: access as WagoManagedAccessRow };
  }

  /**
   * Runs `start` while nothing else touches the controller and returns once it is done; what it returns goes on in the
   * background, still holding the lock.
   */
  private begin(
    controllerId: number,
    keys: string[],
    start: (lock: ControllerLock) => Promise<Follow | undefined>,
  ): Promise<void> {
    if (this.active.has(controllerId)) return Promise.reject(new ConflictException(BUSY_MESSAGE));
    this.active.add(controllerId);
    const abort = new AbortController();
    const stop = () => abort.abort();
    this.shutdown.signal.addEventListener('abort', stop, { once: true });
    return new Promise<void>((resolve, reject) => {
      void withControllerLock(this.storage.deviceOperations, { keys, limitMs: OPERATION_MS, abort }, async (lock) => {
        const follow = await start(lock);
        resolve();
        await follow?.(lock);
      })
        .then((result) => {
          if (result === BUSY) reject(new ConflictException(BUSY_MESSAGE));
        })
        .catch((error) => {
          // After the start, the request is answered and this only reaches the log.
          reject(error);
          if (!this.shutdown.signal.aborted)
            this.context.logger.warn(`WAGO controller ${controllerId}: a change could not be started or followed.`);
        })
        .finally(() => {
          this.shutdown.signal.removeEventListener('abort', stop);
          this.active.delete(controllerId);
          this.updating.delete(controllerId);
        });
    });
  }

  private keys({ access }: Target, address = access.host): string[] {
    return [setupLock(access.host), setupLock(address), access.fingerprint];
  }

  private async run(
    lock: ControllerLock,
    login: SshTarget,
    script: string,
    options: Partial<ScriptOptions> = {},
  ): Promise<string> {
    await lock.assertOwned();
    return runScript(login, script, { timeoutMs: 2 * 60_000, signal: lock.signal, ...options });
  }

  /** A login with the kept key at `address`, with the reasons a person can act on. */
  private async login({ access }: Target, address: string, signal: AbortSignal): Promise<SshTarget> {
    const login = await this.access.open(access, address, signal).catch((error) => {
      if (error instanceof WagoSshError && error.failure === 'host-key-changed')
        throw new ConflictException('The device at this address is not this controller.');
      throw new ConflictException('The controller cannot be reached at this address.');
    });
    if (!login)
      throw new ConflictException('The controller does not accept the stored access any more. Set it up again.');
    return login;
  }

  // Updates

  /** Starts the update of a controller to the version this server installs. */
  async update(controllerId: number): Promise<void> {
    const target = await this.target(controllerId);
    const release = await this.artifacts.current();
    const to = await this.desiredVersion();
    if (!release || !to) throw new ConflictException('This server has no runtime to install.');
    const setup = await this.storage.commissioningSessions.get(target.access.sessionId);
    const principal = storedPrincipal(setup?.initiatingPrincipal);
    this.updating.add(controllerId);
    await this.begin(controllerId, this.keys(target), async (lock) => {
      const login = await this.login(target, target.access.host, lock.signal);
      const value: UpdateChange = {
        token: randomBytes(16).toString('hex'),
        principal,
        from: target.controller.runtimeVersion || null,
        to,
      };
      // An automatic change to a controller never happens without a record of who set it up.
      if (!(await this.audit(controllerId, 'wago.runtime_update', value, 'attempted', this.versions(value))))
        throw new ConflictException('The audit log is unavailable.');
      await this.write(controllerId, 'update', 'running', value);
      return async () => {
        if (await this.startUpdate(lock, login, controllerId, value, release))
          await this.follow(lock, login, controllerId, 'update', value);
      };
    }).catch((error) => {
      this.updating.delete(controllerId);
      throw error;
    });
  }

  private versions({ from, to }: UpdateChange): Record<string, string> {
    return { runtimeVersion: to, ...(from ? { previousRuntimeVersion: from } : {}) };
  }

  /** Stages the bundle and launches the switch. False when nothing was changed and there is nothing to follow. */
  private async startUpdate(
    lock: ControllerLock,
    login: SshTarget,
    controllerId: number,
    value: UpdateChange,
    release: RuntimeBundle & object,
  ): Promise<boolean> {
    const profile = releaseProfile(release);
    try {
      const bundle = await this.artifacts.acquire(release.digest);
      try {
        await this.run(
          lock,
          login,
          prepareSwitchScript(value.token, { profile, bootHook: wagoRuntimeBootScript('', profile) }),
        );
        await this.run(lock, login, stageScript(bundle, { profile }), { file: bundle.path, timeoutMs: 30 * 60_000 });
      } finally {
        await rm(bundle.directory, { recursive: true, force: true });
      }
    } catch (error) {
      if (lock.signal.aborted) return false;
      // Nothing changed yet. A controller that is away is simply tried again later.
      if (error instanceof WagoSshError) await this.forget(controllerId, 'update');
      else await this.updateFailed(controllerId, value, 'prepare', true, detailsOf(error));
      return false;
    }
    // A lost answer says nothing about whether the switch started: the controller's status does.
    await this.run(lock, login, launchSwitchScript(value.token)).catch(() => undefined);
    return true;
  }

  private async updateFailed(
    controllerId: number,
    value: UpdateChange,
    reason: SoftwareFailureReason,
    restored: boolean,
    details: string | null = null,
  ) {
    await this.write(controllerId, 'update', 'failed', {
      ...value,
      unconfirmed: reason === 'unconfirmed',
      failure: { reason, restored, details, at: new Date().toISOString() },
    });
    this.context.logger.warn(`WAGO controller ${controllerId}: update to ${value.to} failed (${reason}).`);
    await this.audit(controllerId, 'wago.runtime_update', value, 'failed', {
      ...this.versions(value),
      failure: reason,
    });
  }

  /** "Try again": the record of the failure goes, and the update starts at once. */
  async retry(controllerId: number): Promise<ControllerManagement> {
    const update = await this.read<UpdateChange>(controllerId, 'update');
    if (update?.row.state === 'failed') {
      await this.forget(controllerId, 'update');
      await this.update(controllerId).catch(async (error) => {
        await this.write(controllerId, 'update', 'failed', update.value);
        throw error;
      });
    }
    return this.management(controllerId);
  }

  // Connection changes

  async changeConnection(
    controllerId: number,
    body: unknown,
    principal: PluginAuditPrincipal,
  ): Promise<ControllerManagement> {
    const { address, mqttServerId } = connectionInput(body);
    const target = await this.target(controllerId);
    const previous = target.controller.mqttServerId;
    if (!previous) throw new ConflictException(SETUP_AGAIN);
    // With a new address and the same server nothing on the controller has to restart.
    const addressOnly = mqttServerId === previous && address !== target.access.host;
    await this.begin(controllerId, this.keys(target, address), async (lock) => {
      if ((await this.read(controllerId, 'update'))?.row.state === 'running') throw new ConflictException(BUSY_MESSAGE);
      const login = await this.login(target, address, lock.signal);
      const value: ConnectionChangeRecord = {
        token: randomBytes(16).toString('hex'),
        principal,
        mqttServerId,
        previousMqttServerId: previous,
        renewed: mqttServerId === previous,
      };
      if (addressOnly) {
        await this.audit(controllerId, 'wago.network_change', value, 'attempted');
        await this.moved(target.access, address);
        await this.forget(controllerId, 'connection');
        await this.audit(controllerId, 'wago.network_change', value, 'succeeded');
        return;
      }
      const broker = await this.context.getMqttServerConfig(mqttServerId);
      if (!broker) throw new NotFoundException(`MQTT server ${mqttServerId} not found`);
      assertCommissioningBroker(broker);
      value.renewed ||= await sharesLogins(this.context, previous, broker);
      const status = await this.status(lock, login);
      if (status.state === 'running') throw new ConflictException(BUSY_MESSAGE);
      const profile = releaseProfile((await this.artifacts.current()) ?? {});
      await this.run(lock, login, prepareSwitchScript(value.token, { profile }));
      await this.audit(controllerId, 'wago.network_change', value, 'attempted');
      // On the same server this ends the old password at once, so the switch follows without further steps.
      const settings = await provisionConnection(this.context, this.wago, target.controller, value, broker);
      await this.write(controllerId, 'connection', 'running', value);
      await this.moved(target.access, address);
      await this.run(lock, login, launchSwitchScript(value.token, settings)).catch(() => undefined);
      return () => this.follow(lock, login, controllerId, 'connection', value);
    });
    return this.management(controllerId);
  }

  private async moved(access: WagoManagedAccessRow, address: string): Promise<void> {
    if (address === access.host) return;
    await this.storage.managedAccess.update({ sessionId: access.sessionId }, { host: address });
    await this.storage.commissioningSessions.update(
      { id: access.sessionId },
      { targetHost: address, updatedAt: new Date().toISOString() },
    );
  }

  private async connectionDone(controllerId: number, value: ConnectionChangeRecord): Promise<void> {
    const access = await this.access.latest(controllerId);
    await this.storage.controllers.update(
      { id: controllerId },
      {
        mqttServerId: value.mqttServerId,
        credentialMqttServerId: value.mqttServerId,
        credentialEpoch: randomUUID(),
        lastHeartbeatAt: null,
        updatedAt: new Date().toISOString(),
      },
    );
    if (access)
      await this.storage.commissioningSessions.update(
        { id: access.sessionId },
        { mqttServerId: value.mqttServerId, updatedAt: new Date().toISOString() },
      );
    const { mqttServerId: next, previousMqttServerId: previous } = value;
    if (next !== previous) await this.wago.retireLogin(controllerId, previous);
    await this.forget(controllerId, 'connection');
    await this.wago.refreshNetworkConnection(controllerId).catch(() => undefined);
    await this.audit(controllerId, 'wago.network_change', value, 'succeeded');
  }

  private async connectionFailed(
    controllerId: number,
    value: ConnectionChangeRecord,
    restored: boolean,
    unconfirmed = false,
  ) {
    await this.write(controllerId, 'connection', 'failed', {
      ...value,
      unconfirmed,
      failure: { mqttServerName: await this.serverName(value.mqttServerId), restored },
    });
    // The login made for the server the controller could not move to is of no use.
    if (restored && !value.renewed) await this.wago.retireLogin(controllerId, value.mqttServerId);
    this.context.logger.warn(`WAGO controller ${controllerId}: the connection was not changed.`);
    await this.audit(controllerId, 'wago.network_change', value, 'failed');
  }

  // Following

  private async status(lock: ControllerLock, login: SshTarget): Promise<SwitchStatus> {
    return parseSwitchStatus(await this.run(lock, login, switchStatusScript(), { timeoutMs: 45_000 }));
  }

  private async follow(
    lock: ControllerLock,
    login: SshTarget,
    controllerId: number,
    kind: ChangeKind,
    value: UpdateChange | ConnectionChangeRecord,
  ): Promise<void> {
    for (const deadline = Date.now() + this.followMs; ;) {
      let status: SwitchStatus | null = null;
      try {
        status = await this.status(lock, login);
      } catch (error) {
        if (lock.signal.aborted) return;
        if (!(error instanceof WagoSshError || error instanceof ControllerCommandError)) throw error;
      }
      if (status && status.state !== 'running') return this.settle(controllerId, kind, value, status);
      if (Date.now() >= deadline) break;
      // Shutting down leaves the change running: the next start follows it again.
      try {
        await pause(this.pollEveryMs, lock.signal);
      } catch {
        return;
      }
    }
    if (kind === 'update') await this.updateFailed(controllerId, value as UpdateChange, 'unconfirmed', false);
    else await this.connectionFailed(controllerId, value as ConnectionChangeRecord, false, true);
  }

  /** Records how the controller says the switch ended. */
  private async settle(
    controllerId: number,
    kind: ChangeKind,
    value: UpdateChange | ConnectionChangeRecord,
    status: SwitchStatus,
  ): Promise<void> {
    const own = status.state !== 'idle' && status.token === value.token;
    const done = own && status.state === 'done';
    // Without a journal of this change it never reached the switch.
    const reason =
      own && (status.state === 'restored' || status.state === 'restore-failed')
        ? (REASONS.find((known) => known === status.reason) ?? 'interrupted')
        : 'interrupted';
    const restored = !own || status.state === 'restored';
    if (kind === 'connection') {
      const change = value as ConnectionChangeRecord;
      if (done) return this.connectionDone(controllerId, change);
      // A renewed password that never reached the controller leaves the old one it has refused.
      return this.connectionFailed(controllerId, change, restored && !(change.renewed && reason === 'interrupted'));
    }
    if (!done) return this.updateFailed(controllerId, value as UpdateChange, reason, restored);
    await this.forget(controllerId, 'update');
    await this.audit(controllerId, 'wago.runtime_update', value, 'succeeded', this.versions(value as UpdateChange));
  }

  // Looking after running changes and due updates

  async scan(): Promise<void> {
    if (this.shutdown.signal.aborted) return;
    const desired = await this.desiredVersion();
    for (const row of await this.storage.controllerChanges.find({})) {
      if (this.active.has(row.controllerId)) continue;
      const value = JSON.parse(row.metadata) as UpdateChange | ConnectionChangeRecord;
      if (row.state === 'running' || (value.unconfirmed && this.online(row.controllerId)))
        await this.resume(row, value).catch(() => undefined);
    }
    if (desired) await this.updateDue(desired);
  }

  private online(controllerId: number): boolean {
    return Date.now() - (this.wago.values.read(controllerId).heartbeatReceivedAt ?? 0) < STALE_AFTER_MS;
  }

  /** Follows a change that was running when Attraccess stopped, or that it could not see to its end. */
  private async resume(row: WagoControllerChangeRow, value: UpdateChange | ConnectionChangeRecord): Promise<void> {
    const access = await this.access.latest(row.controllerId);
    const controller = await this.storage.controllers.get(row.controllerId);
    // "Set up again" or a removal replaced the controller's state.
    if (!controller || !isReady(access)) return this.forget(row.controllerId, row.kind as ChangeKind);
    const target = { controller, access: access as WagoManagedAccessRow };
    await this.begin(row.controllerId, this.keys(target), async (lock) => {
      const login = await this.login(target, target.access.host, lock.signal);
      // Asked once before waiting: an unconfirmed change keeps its failure until the controller answers.
      const status = await this.status(lock, login);
      if (status.state === 'running') {
        await this.write(row.controllerId, row.kind as ChangeKind, 'running', value);
        return () => this.follow(lock, login, row.controllerId, row.kind as ChangeKind, value);
      }
      await this.settle(row.controllerId, row.kind as ChangeKind, value, status);
    });
  }

  private async updateDue(desired: string): Promise<void> {
    for (const controller of await this.storage.controllers.find({ where: { trustState: 'claimed' } })) {
      if (this.updating.size >= UPDATES_AT_ONCE) return;
      const { id, runtimeVersion } = controller;
      if (this.active.has(id) || !runtimeVersion || runtimeVersion === desired || !this.online(id)) continue;
      if (!isReady(await this.access.latest(id))) continue;
      const update = await this.read<UpdateChange>(id, 'update');
      // A failed version is not tried again by itself.
      if (update && (update.row.state === 'running' || update.value.to === desired)) continue;
      await this.update(id).catch(() => {
        // Busy or unreachable: nothing was changed, and the next scan looks again.
      });
    }
  }
}

/** Output of a failed preparation, for support. The preparing scripts get no secrets. */
function detailsOf(error: unknown): string | null {
  if (error instanceof ControllerCommandError) return error.output.trim().slice(-1000) || null;
  return error instanceof Error ? error.message.slice(0, 300) : null;
}
