import { PluginAuditPrincipal, PluginContext, PluginStorageUniqueViolation } from '@attraccess/plugins-backend-sdk';

import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

import { randomUUID, createHash } from 'node:crypto';

import { WagoCommissioningReadiness } from '../readiness/readiness';

import { managedHostHelper } from './provisioning/helper';

import { WagoRuntimeArtifactsService } from '../artifacts/service';

import { WagoService } from '../../controllers/service';

import {
  RuntimeUpdateError,
  type RuntimeUpdateRecord,
  type ManagedRuntimeUpdateHost,
  type RuntimeUpdateStore,
} from '../update/coordinator';

import { MANAGED_HELPER_PROTOCOL, signInstaller } from './provisioning/installer';

import { isSwitchingOver } from '../update/switch-over';
import { STALE_AFTER_MS } from '../../controllers/presence';

import { WagoManagedRuntimeReconciliation } from './reconciliation';

import type { WagoManagedAccess } from './access.entity';

import { rootLoginAccepted, rootLoginOpen } from './root-login';

@Injectable()
export class WagoManagedRuntimeService
  extends WagoManagedRuntimeReconciliation
  implements OnApplicationBootstrap, OnModuleDestroy
{
  constructor(
    @Inject(Symbol.for('attraccess.plugin.context')) context: PluginContext,
    @Inject(WagoService) wago: WagoService,
    @Inject(WagoRuntimeArtifactsService) artifacts: WagoRuntimeArtifactsService,
    @Inject(WagoCommissioningReadiness) readiness: WagoCommissioningReadiness,
  ) {
    super(context, wago, artifacts, readiness);
  }

  /**
   * The last step of a setup: only the restricted account's key may log in, verified across a reboot. Until the change
   * is committed, the controller's own watchdog restores the previous SSH policy.
   */
  async secure(sessionId: number, signal: AbortSignal): Promise<void> {
    const access = await this.loadSession(sessionId);
    if (!access || ['retiring', 'retired', 'pending'].includes(access.state))
      throw new Error('No managed access to secure');
    const status = await this.connection(access, `access-status ${access.token}`, signal);
    if (status === 'cutover\n') {
      await this.connection(access, `access-restore ${access.token}`, signal);
      throw new Error('An unconfirmed SSH change was rolled back');
    }
    const committed = status === 'committed\n';
    if (!committed) await this.cutOver(access, signal);
    await this.assertHardened(access, signal);
    if (!committed) {
      await this.verifyReboot(access, signal);
      await this.connection(access, `access-commit ${access.token}`, signal);
    }
    await this.setActiveState(sessionId, 'managed');
  }

  /** The controller's heartbeat since `since` with a current state of the same boot, so live values arrive. */
  async live(controllerId: number, since: number): Promise<boolean> {
    const controller = await this.controllers.get(controllerId);
    const heartbeat = this.heartbeats.get(controllerId);
    if (!controller?.mqttServerId || !heartbeat || heartbeat.receivedAt <= since) return false;
    const prefix = (await this.wago.getSettings()).operationalPrefix;
    const state = this.readiness.observe(controller.mqttServerId, controller.hardwareId, prefix);
    return !!state && state.streamId === heartbeat.streamId && state.connected && state.hardwareAvailable;
  }

  /** Confirms the running image once management is complete, so commands are no longer blocked. */
  async confirmRuntime(controllerId: number): Promise<void> {
    await this.refreshRuntimePolicy(controllerId);
  }

  private async cutOver(access: WagoManagedAccess, signal: AbortSignal): Promise<void> {
    await this.prove(access, signal);
    const password = this.credentials(access).recoveryPassword;
    if (!(await rootLoginAccepted(access.host, access.fingerprint, password)))
      throw new Error('Root recovery path is unverified');
    await this.setActiveState(access.sessionId, 'verified');
    await this.connection(access, `access-key-commit ${access.token}`, signal);
    await this.prove(access, signal);
    await this.connection(access, `access-cutover ${access.token}`, signal);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  private async assertHardened(access: WagoManagedAccess, signal: AbortSignal): Promise<void> {
    await this.prove(access, signal);
    if ((await this.connection(access, `access-policy ${access.token}`, signal)) !== 'OK\n')
      throw new Error('Managed SSH policy is unverified');
    const password = this.credentials(access).recoveryPassword;
    if (await rootLoginOpen(access.host, access.fingerprint, password)) throw new Error('Root SSH remains enabled');
    await this.prove(access, signal);
  }

  /** Requires the next boot to keep the hardened policy. */
  private async verifyReboot(access: WagoManagedAccess, signal: AbortSignal): Promise<void> {
    const bootId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\n$/;
    const boot = await this.connection(access, `access-boot ${access.token}`, signal);
    if (!bootId.test(boot)) throw new Error('Controller boot identity unavailable');
    await this.connection(access, `access-reboot ${access.token}`, signal).catch(() => undefined);
    const deadline = Date.now() + 3 * 60_000;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 1000));
      try {
        const next = await this.connection(access, `access-boot ${access.token}`, signal);
        if (next !== boot && bootId.test(next)) {
          await this.assertHardened(access, signal);
          return;
        }
      } catch {
        // Disconnects are expected while it restarts; the deadline and the controller's watchdog stay independent.
      }
    }
    throw new Error('Managed reboot verification failed');
  }

  public async onModuleDestroy() {
    this.destroyed = true;
    if (this.timer) clearInterval(this.timer);
    const stopped = this.coordinator?.stop();
    for (const operation of this.connections) operation.abort();
    await stopped;
    this.heartbeats.clear();
    this.heartbeatStreams.clear();
    this.runtimeActivations.clear();
    this.verifyingControllers.clear();
  }

  protected async auditUpdate(record: RuntimeUpdateRecord) {
    const access = await this.required(record.controllerId);
    const session = await this.sessions.get(access.sessionId);
    if (!session) throw new RuntimeUpdateError('audit');
    const principal = JSON.parse(session.initiatingPrincipal ?? 'null') as PluginAuditPrincipal | null;
    if (!principal || !Number.isSafeInteger(principal.userId) || principal.userId <= 0)
      throw new RuntimeUpdateError('audit');
    const receipt = await this.context.audit.record({
      action: 'wago.runtime_update',
      operationId: randomUUID(),
      principal,
      outcome: record.phase === 'current' ? 'succeeded' : record.failure ? 'failed' : 'attempted',
      subject: { type: 'wago.controller', id: record.controllerId },
      details: {
        phase: record.phase,
        imageId: record.desiredImageId,
        buildId: record.buildId,
        ...(record.installerSha256 ? { installerSha256: record.installerSha256 } : {}),
        ...(record.failure ? { failure: record.failure } : {}),
      },
    });
    if (receipt.status !== 'recorded') throw new RuntimeUpdateError('audit');
  }

  protected updateHost(): ManagedRuntimeUpdateHost {
    const command = async (id: number, action: string, token: string, signal: AbortSignal, extra = '') =>
      this.connection(await this.required(id), `${action} ${token}${extra ? ` ${extra}` : ''}`, signal);
    return {
      inspect: async (id, signal) => {
        const access = await this.required(id);
        const controller = await this.controllers.findOne({ where: { id, trustState: 'claimed' } });
        const output = await this.connection(access, `inspect ${access.token}`, signal);
        const match = new RegExp(
          `^${MANAGED_HELPER_PROTOCOL}\\n([a-f0-9]{64})\\n(sha256:[a-f0-9]{64}) (true|false)\\n$`,
        ).exec(output);
        if (!match) throw new RuntimeUpdateError('incompatible');
        return {
          imageId: match[2],
          runtimeVersion: this.heartbeats.get(id)?.runtimeVersion ?? controller?.runtimeVersion,
          claimed: !!controller,
          managed: true,
          compatible: true,
          online: match[3] === 'true',
        };
      },
      prepare: async (id, desired, signal) => {
        const access = await this.required(id);
        const inspect = async () => {
          const output = await this.connection(access, `inspect ${access.token}`, signal);
          return new RegExp(
            `^${MANAGED_HELPER_PROTOCOL}\\n([a-f0-9]{64})\\n(sha256:[a-f0-9]{64}) (true|false)\\n$`,
          ).exec(output);
        };
        let match = await inspect();
        if (!match) throw new RuntimeUpdateError('incompatible');
        const helper = managedHostHelper(desired);
        const digest = createHash('sha256').update(helper).digest('hex');
        if (match[1] !== digest) {
          const signature = signInstaller(this.credentials(access).installerPrivateKey, access.token, helper);
          if (
            (await this.connection(
              access,
              `installer-publish ${access.token} ${digest} ${Buffer.byteLength(helper)} ${signature}`,
              signal,
              Buffer.from(helper),
            )) !== 'OK\n'
          )
            throw new RuntimeUpdateError('incompatible');
          match = await inspect();
        }
        if (match?.[1] !== digest) throw new RuntimeUpdateError('incompatible');
      },
      stage: async (id, token, desired, signal) => {
        const bundle = await this.artifacts.acquire(desired.digest);
        try {
          await this.connection(
            await this.required(id),
            `stage ${token} ${desired.digest} ${desired.bytes} ${desired.imageId} ${desired.image}`,
            signal,
            bundle.path,
          );
        } catch (error) {
          throw error instanceof RuntimeUpdateError ? error : new RuntimeUpdateError('transfer');
        } finally {
          await bundle.cleanup();
        }
      },
      activate: async (id, token, artifact, signal) => {
        const heartbeat = this.heartbeats.get(id);
        // Managed SSH and the token-owned staged journal prove which container
        // is being replaced. A stalled runtime must not need MQTT to repair it.
        this.runtimeActivations.set(token, {
          imageId: artifact.imageId,
          startedAt: Date.now(),
          previousStreamId: heartbeat?.streamId,
        });
        this.verifyingControllers.add(id);
        // Switch-over: the old runtime is told to take its disconnect values before it is replaced. A broker that
        // cannot deliver this does not stop the update; the new runtime applies the same values when it starts.
        if (heartbeat)
          await this.wago
            .setRuntimePolicy?.(id, artifact.imageId, heartbeat.imageId, heartbeat.runtimePolicyToken)
            ?.catch(() => this.context.logger.warn(`Could not announce the runtime switch-over to CC100 ${id}.`));
        await command(id, 'activate', token, signal);
      },
      verify: async (id, _token, imageId, since, signal) => {
        const controller = await this.controllers.findOne({ where: { id, trustState: 'claimed' } });
        if (!controller) throw new RuntimeUpdateError('offline');
        if (!controller.mqttServerId) throw new RuntimeUpdateError('offline');
        const prefix = (await this.wago.getSettings()).operationalPrefix;
        const activation = _token === null ? undefined : this.runtimeActivations.get(_token);
        const freshSince = Math.max(since, activation?.startedAt ?? since);
        // A controller nobody configured yet never reports ready: being connected with working hardware is its proof.
        const unconfigured = !(await this.storage.configurationRevisions.count({ controllerId: id, state: 'applied' }));
        for (let attempt = 0; attempt < 120; attempt++) {
          signal.throwIfAborted();
          const heartbeat = this.heartbeats.get(id);
          const state = this.readiness.observe(controller.mqttServerId, controller.hardwareId, prefix);
          if (
            heartbeat?.imageId === imageId &&
            (_token === null ||
              (activation?.imageId === imageId && heartbeat.streamId !== activation.previousStreamId)) &&
            heartbeat.timestamp > freshSince &&
            heartbeat.receivedAt > freshSince &&
            Date.now() - heartbeat.receivedAt < STALE_AFTER_MS &&
            state?.timestamp > freshSince &&
            Date.now() - state.timestamp < STALE_AFTER_MS &&
            state.streamId === heartbeat.streamId &&
            (state.ready ||
              (unconfigured && !state.configurationAccepted && state.connected && state.hardwareAvailable))
          )
            return { imageId, observedAt: heartbeat.receivedAt, permanent: true, ready: true };
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        throw new RuntimeUpdateError('readiness');
      },
      accept: async (id, token, signal) => {
        await command(id, 'accept', token, signal);
      },
      acknowledge: async (id, token, signal) => {
        try {
          await command(id, 'acknowledge', token, signal);
        } finally {
          this.runtimeActivations.delete(token);
          this.verifyingControllers.delete(id);
        }
      },
      recover: async (id, token, previous, signal) => {
        try {
          await command(id, 'recover', token, signal, previous);
        } finally {
          this.runtimeActivations.delete(token);
          this.verifyingControllers.delete(id);
        }
      },
    };
  }

  /** Creates the update-state row of a controller once; a concurrent creator wins without error. */
  protected async ensureUpdateRow(controllerId: number): Promise<void> {
    if (await this.updates.get(controllerId)) return;
    try {
      await this.updates.insert({ controllerId });
    } catch (error) {
      if (!(error instanceof PluginStorageUniqueViolation)) throw error;
    }
  }

  protected updateStore(): RuntimeUpdateStore {
    const owners = new Map<string, string>();
    return {
      acquire: async (controllerId, owner, now, until) => {
        const access = await this.required(controllerId);
        if (!(await this.operations.acquire(access.fingerprint, owner, now, until))) return false;
        try {
          await this.assertNetworkSettled(controllerId);
          await this.required(controllerId);
        } catch (error) {
          await this.operations.release(access.fingerprint, owner);
          throw error;
        }
        owners.set(owner, access.fingerprint);
        await this.ensureUpdateRow(controllerId);
        return true;
      },
      load: async (controllerId) => {
        const row = await this.updates.get(controllerId);
        return row?.metadata ? (JSON.parse(row.metadata) as RuntimeUpdateRecord) : null;
      },
      save: async (record, owner, now) => {
        const fingerprint = owners.get(owner);
        if (!fingerprint) throw new Error('Update lease lost');
        // The lease check and the write share one transaction, which the host serializes: a lease that is
        // still held when the metadata is written cannot be taken over in between.
        const saved = await this.context.persistence.transaction(async (scope) => {
          const held = await this.storage.deviceOperations.count(
            { fingerprint, owner, leaseUntil: { gt: new Date(now) } },
            { scope },
          );
          if (held !== 1) return 0;
          return this.updates.update(
            { controllerId: record.controllerId },
            { metadata: JSON.stringify(record) },
            { scope },
          );
        });
        if (saved !== 1) throw new Error('Update lease lost');
        this.applySavedSwitchOver(record.controllerId, isSwitchingOver(record));
      },
      release: async (_id, owner) => {
        const fingerprint = owners.get(owner);
        if (fingerprint) await this.operations.release(fingerprint, owner);
        owners.delete(owner);
      },
    };
  }
}
