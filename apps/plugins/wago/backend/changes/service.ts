/**
 * Updates and connection changes. Both are one "switch the runtime, or go back" operation that the controller carries
 * out on its own (`scripts/switch.sh`); this service starts it and records how it ended.
 */
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { ControllerManagement, SoftwareFailureReason } from '../../shared/management';
import { isReady, WagoAccessService } from '../access/access';
import { STALE_AFTER_MS } from '../controllers/presence';
import { WagoService } from '../controllers/service';
import { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';
import type { ControllerLock } from '../runtime/device-operations';
import { wagoRuntimeBootScript } from '../runtime/boot';
import { releaseProfile } from '../setup/check';
import { storedPrincipal } from '../setup/audit';
import { sleep } from '../setup/sleep';
import { ControllerCommandError, type SshTarget } from '../ssh/session';
import { WagoSshError } from '../ssh/ssh-errors';
import { openWagoStorage, type WagoManagedAccessRow } from '../storage';
import {
  launchSwitchScript,
  prepareSwitchScript,
  stageScript,
  type RuntimeBundle,
  type SwitchStatus,
} from './device-scripts';
import { Backoff } from './backoff';
import { connectionBroker, connectionInput, provisionConnection, sharesLogins } from './connection';
import {
  isOpen,
  type ConnectionChangeRecord,
  type ControllerChange,
  type StoredChange,
  type UpdateChange,
} from './model';
import { controllerOverview, serverName } from './overview';
import { BusyException, SETUP_AGAIN, WagoControllerOperations } from './operations';
import { WagoChangeRecords } from './records';

const SCAN_EVERY_MS = 30_000;
const POLL_EVERY_MS = 5_000;
/** The controller goes back by itself after five minutes without a report; this leaves room for the restore. */
const FOLLOW_MS = 12 * 60_000;
const UPDATES_AT_ONCE = 2;
/** An automatic update that could not start this often, after about an hour, is shown as failed. */
const START_TRIES = 8;

const REASONS: SoftwareFailureReason[] = ['prepare', 'start-failed', 'not-reported', 'interrupted', 'unconfirmed'];

const newToken = () => randomBytes(16).toString('hex');

@Injectable()
export class WagoChangeService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private scanning = false;
  private readonly updating = new Set<number>();
  private readonly backoff = new Backoff();
  private readonly operations: WagoControllerOperations;
  private readonly records: WagoChangeRecords;
  /** How long to wait between two looks at a switching controller. */
  pollEveryMs = POLL_EVERY_MS;
  followMs = FOLLOW_MS;

  constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
    @Inject(WagoAccessService) private readonly access: WagoAccessService,
    @Inject(WagoRuntimeArtifactsService) private readonly artifacts: WagoRuntimeArtifactsService,
  ) {
    this.records = new WagoChangeRecords(context);
    this.operations = new WagoControllerOperations(context, access);
  }

  private get storage() {
    return openWagoStorage(this.context);
  }

  onApplicationBootstrap(): void {
    const scan = () => this.scan().catch(() => this.context.logger.warn('WAGO updates could not be checked.'));
    this.timer = setInterval(() => void scan(), SCAN_EVERY_MS).unref();
    void scan();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.operations.stop();
  }

  async management(controllerId: number): Promise<ControllerManagement> {
    return controllerOverview(controllerId, {
      context: this.context,
      access: this.access,
      records: this.records,
      desired: await this.desiredVersion(),
      online: this.online(controllerId),
    });
  }

  private async desiredVersion(): Promise<string | null> {
    return (await this.artifacts.current().catch(() => null))?.manifest.runtimeVersion ?? null;
  }

  private online(controllerId: number): boolean {
    return Date.now() - (this.wago.values.read(controllerId).heartbeatReceivedAt ?? 0) < STALE_AFTER_MS;
  }

  // Updates

  /** Starts the update of a controller to the version this server installs; `by` is absent for an automatic one. */
  async update(controllerId: number, by?: PluginAuditPrincipal): Promise<void> {
    const target = await this.operations.target(controllerId);
    const release = await this.artifacts.current();
    if (!release) throw new ConflictException('This server has no runtime to install.');
    const to = release.manifest.runtimeVersion;
    const setup = await this.storage.commissioningSessions.get(target.access.sessionId);
    await this.operations.begin(controllerId, this.operations.keys(target), async (lock) => {
      const login = await this.operations.login(target, target.access.host, lock.signal);
      const settled = await this.settleOpen(lock, login, controllerId);
      // An update whose end was not known went through after all.
      if (settled.some((change) => change.kind === 'update' && change.value.to === to)) return;
      const change: ControllerChange & { kind: 'update' } = {
        kind: 'update',
        value: {
          token: newToken(),
          principal: by ?? storedPrincipal(setup?.initiatingPrincipal),
          from: target.controller.runtimeVersion || null,
          to,
        },
      };
      // A controller is never changed without a record of who asked for it, or set it up.
      if (!(await this.records.audit(controllerId, change, 'attempted')))
        throw new ConflictException('The audit log is unavailable. Try again later.');
      await this.records.write(controllerId, change, 'running');
      this.updating.add(controllerId);
      return async () => {
        try {
          if (await this.startUpdate(lock, login, controllerId, change, release, !by))
            await this.follow(lock, login, controllerId, change);
        } finally {
          this.updating.delete(controllerId);
        }
      };
    });
  }

  /** Stages the bundle and launches the switch. False when nothing was changed and there is nothing to follow. */
  private async startUpdate(
    lock: ControllerLock,
    login: SshTarget,
    controllerId: number,
    change: ControllerChange & { kind: 'update' },
    release: RuntimeBundle & object,
    automatic: boolean,
  ): Promise<boolean> {
    const profile = releaseProfile(release);
    const { token } = change.value;
    try {
      const bundle = await this.artifacts.acquire(release.digest);
      try {
        await this.operations.run(
          lock,
          login,
          prepareSwitchScript(token, { profile, bootHook: wagoRuntimeBootScript('', profile) }),
        );
        await this.operations.run(lock, login, stageScript(bundle, { profile }), {
          file: bundle.path,
          timeoutMs: 30 * 60_000,
        });
      } finally {
        await rm(bundle.directory, { recursive: true, force: true });
      }
      await this.launch(lock, login, launchSwitchScript(token));
      return true;
    } catch (error) {
      if (lock.signal.aborted) return false;
      // Nothing changed yet. A controller that is away is tried again later.
      if (automatic && error instanceof WagoSshError) await this.startLater(controllerId, change, error);
      else await this.updateFailed(controllerId, change.value, { reason: 'prepare', restored: true }, error);
      return false;
    }
  }

  /** A lost answer says nothing about whether the switch started: the controller's status does. */
  private async launch(lock: ControllerLock, login: SshTarget, script: string): Promise<void> {
    await this.operations.run(lock, login, script).catch((error) => {
      if (!(error instanceof WagoSshError) && !(error instanceof ControllerCommandError && error.timedOut)) throw error;
    });
  }

  /** An update that could not start is forgotten and tried again, with growing pauses and not for ever. */
  private async startLater(controllerId: number, { value }: { value: UpdateChange }, error?: unknown): Promise<void> {
    if (this.backoff.postpone(controllerId) >= START_TRIES) {
      this.backoff.clear(controllerId);
      return this.updateFailed(controllerId, value, { reason: 'prepare', restored: true }, error);
    }
    await this.records.forget(controllerId, 'update');
    await this.records.audit(
      controllerId,
      { kind: 'update', value: { ...value, failure: { reason: 'prepare', restored: true, details: null, at: '' } } },
      'failed',
    );
  }

  private async updateFailed(
    controllerId: number,
    value: UpdateChange,
    { reason, restored }: { reason: SoftwareFailureReason; restored: boolean },
    error?: unknown,
  ): Promise<void> {
    // Asked again with the same answer: known already.
    if (value.failure?.reason === reason && !restored && value.unconfirmed) return;
    const failure = { reason, restored, details: detailsOf(error), at: new Date().toISOString() };
    const change: ControllerChange = { kind: 'update', value: { ...value, unconfirmed: !restored, failure } };
    await this.records.write(controllerId, change, 'failed');
    this.context.logger.warn(`WAGO controller ${controllerId}: update to ${value.to} failed (${reason}).`);
    await this.records.audit(controllerId, change, 'failed');
  }

  /** "Try again": the failure stays on record until the update has started. */
  async retry(controllerId: number, principal: PluginAuditPrincipal): Promise<ControllerManagement> {
    if ((await this.records.read(controllerId, 'update'))?.state === 'failed') {
      await this.update(controllerId, principal);
      this.backoff.clear(controllerId);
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
    const shown = await this.operations.target(controllerId);
    await this.operations.begin(controllerId, this.operations.keys(shown, address), async (lock) => {
      const login = await this.operations.login(shown, address, lock.signal);
      await this.settleOpen(lock, login, controllerId);
      const target = await this.operations.target(controllerId);
      const previous = target.controller.mqttServerId;
      if (!previous) throw new ConflictException(SETUP_AGAIN);
      const value: ConnectionChangeRecord = {
        token: newToken(),
        principal,
        // An earlier change may turn out to have gone through: keeping the server shown then means the current one.
        mqttServerId: mqttServerId === shown.controller.mqttServerId ? previous : mqttServerId,
        previousMqttServerId: previous,
        renewed: false,
      };
      const change: ControllerChange = { kind: 'connection', value };
      // With a new address and the same server nothing on the controller has to restart, unless an earlier change left
      // it with a password that the server refuses.
      const failure = (await this.records.read(controllerId, 'connection'))?.value.failure;
      if (value.mqttServerId === previous && address !== target.access.host && failure?.restored !== false) {
        await this.records.audit(controllerId, change, 'attempted');
        await this.moved(target.access, address);
        await this.records.forget(controllerId, 'connection');
        await this.records.audit(controllerId, change, 'succeeded');
        return;
      }
      const broker = await connectionBroker(this.context, this.wago, target.controller, value.mqttServerId);
      value.renewed = value.mqttServerId === previous || (await sharesLogins(this.context, previous, broker));
      const profile = releaseProfile((await this.artifacts.current()) ?? {});
      await this.operations.run(lock, login, prepareSwitchScript(value.token, { profile })).catch(() => {
        throw new ConflictException('The controller is not ready for this change. Try again in a few minutes.');
      });
      await this.records.audit(controllerId, change, 'attempted');
      // On record before the login exists: whatever happens now, it is given up or named later.
      await this.records.write(controllerId, change, 'running');
      if (!value.renewed) await this.wago.rememberLogin(controllerId, value.mqttServerId);
      // On the same server this ends the old password at once, so the switch follows without further steps.
      const settings = await provisionConnection(this.context, this.wago, target.controller, value, broker).catch(
        async (error) => {
          await this.records.forget(controllerId, 'connection');
          if (!value.renewed) await this.wago.retireLogin(controllerId, value.mqttServerId);
          await this.records.audit(controllerId, change, 'failed');
          throw error;
        },
      );
      await this.moved(target.access, address);
      await this.launch(lock, login, launchSwitchScript(value.token, settings)).catch(() => undefined);
      return () => this.follow(lock, login, controllerId, change);
    });
    this.backoff.clear(controllerId);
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
    const { mqttServerId: next, previousMqttServerId: previous } = value;
    const access = await this.access.latest(controllerId);
    const updatedAt = new Date().toISOString();
    await this.storage.controllers.update(
      { id: controllerId },
      {
        mqttServerId: next,
        credentialMqttServerId: next,
        credentialEpoch: randomUUID(),
        lastHeartbeatAt: null,
        updatedAt,
      },
    );
    if (access)
      await this.storage.commissioningSessions.update({ id: access.sessionId }, { mqttServerId: next, updatedAt });
    await this.wago.keepLogin(controllerId, next);
    if (next !== previous) await this.wago.retireLogin(controllerId, previous);
    await this.records.forget(controllerId, 'connection');
    await this.wago
      .refreshNetworkConnection(controllerId)
      .catch(() => this.wago.refreshSubscriptionsAfter('a connection change'));
    // A version applied while the controller was moving went to the former server.
    const controller = await this.storage.controllers.get(controllerId);
    if (controller && next !== previous)
      await this.wago.retainLatestConfiguration(controller, next).catch(() => {
        this.context.logger.warn(`WAGO controller ${controllerId}: its configuration could not be published again.`);
      });
    await this.records.audit(controllerId, { kind: 'connection', value }, 'succeeded');
  }

  private async connectionFailed(
    controllerId: number,
    value: ConnectionChangeRecord,
    { reason, restored, final = restored }: { reason: SoftwareFailureReason; restored: boolean; final?: boolean },
  ): Promise<void> {
    // Asked again with the same answer: known already.
    if (value.failure?.reason === reason && !restored && value.unconfirmed) return;
    const failure = { mqttServerName: await serverName(this.context, value.mqttServerId), restored, reason };
    const change: ControllerChange = { kind: 'connection', value: { ...value, unconfirmed: !final, failure } };
    await this.records.write(controllerId, change, 'failed');
    // The login made for the server the controller could not move to is of no use.
    if (restored && !value.renewed) await this.wago.retireLogin(controllerId, value.mqttServerId);
    this.context.logger.warn(`WAGO controller ${controllerId}: the connection was not changed (${reason}).`);
    await this.records.audit(controllerId, change, 'failed');
  }

  // Following

  private async follow(
    lock: ControllerLock,
    login: SshTarget,
    controllerId: number,
    change: ControllerChange,
  ): Promise<void> {
    for (const deadline = Date.now() + this.followMs; ;) {
      let status: SwitchStatus | null = null;
      try {
        status = await this.operations.status(lock, login);
      } catch (error) {
        // Shutting down leaves the change running: the next start follows it again.
        if (lock.signal.aborted) return;
        if (!(error instanceof WagoSshError || error instanceof ControllerCommandError)) throw error;
      }
      if (status && status.state !== 'running') return void (await this.settle(controllerId, change, status));
      if (Date.now() >= deadline) return this.lost(controllerId, change);
      await sleep(this.pollEveryMs, lock.signal);
    }
  }

  /** The controller did not say how the switch ended. */
  private lost(controllerId: number, change: ControllerChange): Promise<void> {
    const failure = { reason: 'unconfirmed', restored: false } as const;
    return change.kind === 'update'
      ? this.updateFailed(controllerId, change.value, failure)
      : this.connectionFailed(controllerId, change.value, failure);
  }

  /** Records how the controller says the switch ended. True when it went through. */
  private async settle(controllerId: number, change: ControllerChange, status: SwitchStatus): Promise<boolean> {
    const own = status.state !== 'idle' && status.token === change.value.token;
    if (own && status.state === 'done') {
      this.backoff.clear(controllerId);
      if (change.kind === 'connection') await this.connectionDone(controllerId, change.value);
      else {
        // The next report says so too, but until then the update would look due again.
        await this.storage.controllers.update({ id: controllerId }, { runtimeVersion: change.value.to });
        await this.records.forget(controllerId, 'update');
        await this.records.audit(controllerId, change, 'succeeded');
      }
      return true;
    }
    // Without a journal of this change it never reached the controller either.
    const launched = own && 'reason' in status && status.reason !== 'not-launched';
    const restored = status.state !== 'restore-failed';
    const reason = (launched && REASONS.find((known) => known === status.reason)) || 'interrupted';
    if (change.kind === 'connection')
      await this.connectionFailed(
        controllerId,
        change.value,
        // A renewed password that never reached the controller leaves it with the old one, which the server refuses.
        launched ? { reason, restored } : { reason, restored: !change.value.renewed, final: true },
      );
    else if (launched) await this.updateFailed(controllerId, change.value, { reason, restored });
    else await this.startLater(controllerId, change);
    return false;
  }

  /**
   * Settles what an earlier change left open before another one starts, which would overwrite its record here and its
   * journal on the controller. Returns those that went through.
   */
  private async settleOpen(lock: ControllerLock, login: SshTarget, controllerId: number): Promise<StoredChange[]> {
    const open = (await this.records.all(controllerId)).filter(isOpen);
    const status = open.length ? await this.operations.status(lock, login) : null;
    if (status?.state === 'running') throw new BusyException();
    const done: StoredChange[] = [];
    for (const change of open) if (status && (await this.settle(controllerId, change, status))) done.push(change);
    return done;
  }

  // Looking after open changes and due updates

  private busy(controllerId: number): boolean {
    return this.operations.isActive(controllerId) || this.backoff.waiting(controllerId);
  }

  async scan(): Promise<void> {
    if (this.scanning || this.operations.stopping) return;
    this.scanning = true;
    try {
      for (const change of await this.records.all()) {
        if (!isOpen(change) || this.busy(change.controllerId)) continue;
        // Also one that is not heard: it may report to its new server, where nobody listens yet, or have no runtime.
        await this.resume(change).catch(() => undefined);
      }
      await this.updateDue();
    } finally {
      this.scanning = false;
    }
  }

  /** Follows a change that was running when Attraccess stopped, or that it could not see to its end. */
  private async resume(change: StoredChange): Promise<void> {
    const { controllerId, kind } = change;
    const access = await this.access.latest(controllerId);
    const controller = await this.storage.controllers.get(controllerId);
    // "Set up again" or a removal replaced the controller's state.
    if (!controller || !isReady(access)) return this.records.forget(controllerId, kind);
    const target = { controller, access: access as WagoManagedAccessRow };
    await this.operations.begin(controllerId, this.operations.keys(target), async (lock) => {
      const current = await this.records.read(controllerId, kind);
      if (!current || !isOpen(current) || current.value.token !== change.value.token) return;
      let login: SshTarget;
      let status: SwitchStatus;
      try {
        login = await this.operations.login(target, target.access.host, lock.signal);
        // Asked once before waiting: an unconfirmed change keeps its failure until the controller answers.
        status = await this.operations.status(lock, login);
      } catch {
        if (lock.signal.aborted) return;
        this.backoff.postpone(controllerId);
        if (current.state === 'running' && Date.now() - current.at > this.followMs)
          await this.lost(controllerId, current);
        return;
      }
      if (status.state === 'running') {
        // A controller that tries again to go back keeps its failure meanwhile.
        if (!current.value.failure || current.value.failure.reason === 'unconfirmed')
          await this.records.write(controllerId, current, 'running');
        return () => this.follow(lock, login, controllerId, current);
      }
      // The same bad answer again must not be asked for every half minute.
      if (status.state === 'restore-failed') this.backoff.postpone(controllerId);
      await this.settle(controllerId, current, status);
    });
  }

  private async updateDue(): Promise<void> {
    const desired = await this.desiredVersion();
    if (!desired) return;
    for (const controller of await this.storage.controllers.find({ where: { trustState: 'claimed' } })) {
      if (this.updating.size >= UPDATES_AT_ONCE) return;
      const { id, runtimeVersion } = controller;
      if (!runtimeVersion || runtimeVersion === desired || this.busy(id) || !this.online(id)) continue;
      if (!isReady(await this.access.latest(id))) continue;
      const update = await this.records.read(id, 'update');
      // A failed version is not tried again by itself.
      if (update && (update.state === 'running' || update.value.to === desired)) continue;
      await this.update(id).catch(async (error) => {
        if (error instanceof BusyException || this.operations.stopping) return;
        const value = { token: newToken(), principal: null, from: runtimeVersion, to: desired };
        await this.startLater(id, { value }, error);
      });
    }
  }
}

/** Output of a failed preparation, for support. The preparing scripts get no secrets. */
function detailsOf(error: unknown): string | null {
  if (error instanceof ControllerCommandError) return error.output.trim().slice(-1000) || null;
  return error instanceof Error ? error.message.slice(0, 300) : null;
}
