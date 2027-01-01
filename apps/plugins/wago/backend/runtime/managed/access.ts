import { WagoManagedAccess } from './access.entity';

import { randomBytes, createHash } from 'node:crypto';

import { RuntimeUpdateError } from '../update/coordinator';

import { managedSsh } from './transport/ssh';

import { Credentials } from './contracts';

import { ConflictException } from '@nestjs/common';

import { restoreManagementKey } from './key';

import { MANAGED_HELPER_PROTOCOL, installerPublicKey, signInstaller } from './provisioning/installer';

import { managedHostHelper } from './provisioning/helper';

import { type BuildRuntimeArtifact } from '../artifacts/build';

import { WagoManagedRuntimeEnrollment } from './enrollment';

import { type CommissioningOperationGuard } from '../operation-guard';

import {
  WAGO_STOCK_ROOT_PASSWORD,
  decommissionVerificationScript,
  managementRemovalScript,
  runtimeRemovalScript,
  stockRootPasswordScript,
} from '../decommission';

import { decommissionFailure, noManagedAccessFailure } from '../decommission-failure';
import { rootLoginAccepted, runAsRoot } from './root-login';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export abstract class WagoManagedRuntimeAccess extends WagoManagedRuntimeEnrollment {
  protected async prove(access: WagoManagedAccess, signal?: AbortSignal) {
    const nonce = randomBytes(16).toString('hex');
    if ((await this.connection(access, `proof ${nonce}`, signal)) !== `OK ${nonce}\n`)
      throw new Error('Managed key proof failed');
  }

  protected async connection(
    access: WagoManagedAccess,
    header: string,
    signal?: AbortSignal,
    file?: string | Buffer,
    targetHost = access.host,
  ) {
    const operation = new AbortController();
    this.connections.add(operation);
    const abort = () => operation.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 25 * 60_000).unref();
    try {
      if (this.destroyed || signal?.aborted) operation.abort();
      let credentials: Credentials;
      try {
        credentials = this.credentials(access);
      } catch {
        throw new RuntimeUpdateError('management_required');
      }
      return await managedSsh({ ...access, host: targetHost }, credentials.privateKey, header, operation.signal, file);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      operation.abort();
      this.connections.delete(operation);
    }
  }

  protected credentials(access: WagoManagedAccess): Credentials {
    try {
      const value = JSON.parse(this.context.secrets.decrypt(access.encryptedCredentials)) as Credentials;
      if (
        value.sessionId !== access.sessionId ||
        value.host !== access.host ||
        typeof value.hardwareId !== 'string' ||
        !value.hardwareId ||
        value.fingerprint !== access.fingerprint ||
        value.token !== access.token ||
        !/^[A-Za-z0-9_-]{43}$/.test(value.recoveryPassword)
      )
        throw new Error();
      restoreManagementKey(value.privateKey, access.keyFingerprint);
      installerPublicKey(value.installerPrivateKey);
      return value;
    } catch {
      throw new ConflictException('Managed credential envelope is unavailable or does not match this device');
    }
  }

  protected async required(controllerId: number): Promise<WagoManagedAccess> {
    const row = await this.access.findOne({
      where: { controllerId, state: 'managed' },
      orderBy: [{ field: 'sessionId', direction: 'desc' }],
    });
    if (!row) throw new RuntimeUpdateError('management_required');
    return row;
  }

  protected loadSession(sessionId: number): Promise<WagoManagedAccess | null> {
    return this.access.get(sessionId);
  }

  protected async desired(): Promise<BuildRuntimeArtifact> {
    const value = await this.artifacts.current();
    if (
      !value ||
      !('imageId' in value) ||
      !('buildId' in value) ||
      typeof value.imageId !== 'string' ||
      typeof value.buildId !== 'string'
    )
      throw new RuntimeUpdateError('runtime_assets');
    return {
      ...value,
      installerSha256: createHash('sha256')
        .update(managedHostHelper(value as BuildRuntimeArtifact))
        .digest('hex'),
    } as BuildRuntimeArtifact;
  }

  async retryRuntime(controllerId: number): Promise<void> {
    await this.required(controllerId);
    if ((await this.coordinator.reconcile(controllerId, true)) === 'busy')
      throw new ConflictException('Controller is busy; retry after its current operation finishes');
  }

  protected async setActiveState(
    sessionId: number,
    state: 'verified' | 'managed' | 'recovery_required',
  ): Promise<void> {
    const affected = await this.access.update({ sessionId, state: { notIn: ['retiring', 'retired'] } }, { state });
    if (affected !== 1) throw new ConflictException('Managed access is being retired');
  }

  async retryAccess(sessionId: number): Promise<void> {
    let access = await this.loadSession(sessionId);
    if (!access || ['retiring', 'retired'].includes(access.state))
      throw new ConflictException('Managed access cannot be retried');
    const fingerprint = access.fingerprint;
    const owner = randomBytes(16).toString('hex');
    if (!(await this.operations.acquire(access.fingerprint, owner, Date.now(), Date.now() + 60_000)))
      throw new ConflictException('Controller is busy');
    const operation = new AbortController();
    const timer = setTimeout(() => operation.abort(), 50_000).unref();
    try {
      access = await this.loadSession(sessionId);
      if (!access || ['retiring', 'retired'].includes(access.state))
        throw new ConflictException('Managed access cannot be retried');
      if (access.controllerId) await this.assertNetworkSettled(access.controllerId);
      await this.prove(access, operation.signal);
      const status = await this.connection(access, `access-status ${access.token}`, operation.signal);
      await this.operations.assertOwned(access.fingerprint, owner);
      if (status === 'committed\n') {
        if ((await this.connection(access, `access-policy ${access.token}`, operation.signal)) !== 'OK\n')
          throw new Error('Managed SSH policy is unverified');
        await this.setActiveState(sessionId, 'managed');
      } else if (
        status === 'open\n' &&
        (await rootLoginAccepted(access.host, access.fingerprint, this.credentials(access).recoveryPassword))
      ) {
        // Securing it again takes a restart, which only a setup does.
        throw new ConflictException('Password login is open on this controller. Remove it and set it up again');
      } else throw new ConflictException('Wait for the SSH-policy watchdog to restore access before retrying');
    } finally {
      clearTimeout(timer);
      operation.abort();
      await this.operations.release(fingerprint, owner);
    }
    this.wake();
  }

  /**
   * Undoes the commissioning on the device: runtime, managed SSH and root password (see ../decommission). The caller
   * holds the controller's operation lock. Every step can run again, so a failed removal is simply retried.
   */
  async decommission(controllerId: number, guard: CommissioningOperationGuard): Promise<void> {
    const access = await this.latestAccess(controllerId);
    if (!access) throw noManagedAccessFailure();
    let recoveryPassword: string;
    try {
      recoveryPassword = this.credentials(access).recoveryPassword;
    } catch {
      throw decommissionFailure('reading the stored recovery credentials');
    }
    await this.updateRestoreHelper(access, guard.signal);
    // Automatic management must not harden or update the device while it is being undone.
    await this.access.update({ sessionId: access.sessionId }, { state: 'retiring' });
    const password = await this.restoreBootstrapLogin(access, recoveryPassword, guard);
    if (password === null) {
      await this.access.update({ sessionId: access.sessionId }, { state: access.state });
      throw decommissionFailure('restoring bootstrap SSH access (is the controller powered and reachable?)');
    }
    const run = async (step: string, script: string, login = password) => {
      await guard.assertOwned();
      const output = await runAsRoot(access.host, access.fingerprint, login, script).catch(() => '');
      // Bootstrap SSH is back, so an earlier step or attempt may already have changed the CC100.
      if (output !== 'OK\n') throw decommissionFailure(step, true);
    };
    await run('removing the runtime, its image and its credentials', runtimeRemovalScript());
    await run('removing the managed SSH user and keys', managementRemovalScript(access.token));
    await run('resetting the root password to the factory default', stockRootPasswordScript());
    await run('verifying the removal', decommissionVerificationScript(), WAGO_STOCK_ROOT_PASSWORD);
  }

  /**
   * Returns the root password that bootstrap SSH accepts, or null. A hardened controller first restores that policy
   * through the managed key; one that an earlier attempt already cleaned up accepts a password right away. `host` is
   * where the controller is now, when its address changed.
   */
  async restoreBootstrapLogin(
    access: WagoManagedAccess,
    recoveryPassword: string,
    guard: CommissioningOperationGuard,
    host = access.host,
  ): Promise<string | null> {
    // Whatever becomes of the request, this access is no longer known to be the only way in.
    await this.access.update({ sessionId: access.sessionId, state: 'managed' }, { state: 'recovery_required' });
    const restoring = await this.connection(
      access,
      `access-restore ${access.token}`,
      guard.signal,
      undefined,
      host,
    ).then(
      () => true,
      () => false,
    );
    return this.awaitRootLogin(
      { host, fingerprint: access.fingerprint },
      [recoveryPassword, WAGO_STOCK_ROOT_PASSWORD],
      guard.signal,
      restoring ? 30_000 : 0,
      guard.assertOwned,
    );
  }

  /**
   * Waits up to `wait` ms after an `access-restore` for root to accept one of the candidate passwords and returns it,
   * or null. Without a wait it probes once, for a controller whose bootstrap SSH is already back.
   */
  private async awaitRootLogin(
    access: Pick<WagoManagedAccess, 'host' | 'fingerprint'>,
    candidates: string[],
    signal: AbortSignal,
    wait: number,
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<string | null> {
    // The controller restores its SSH policy a moment after it acknowledged the request.
    if (wait) await sleep(3000);
    const deadline = Date.now() + wait;
    while (!signal.aborted) {
      await assertOwned();
      for (const candidate of candidates)
        if (await rootLoginAccepted(access.host, access.fingerprint, candidate)) return candidate;
      if (Date.now() >= deadline) break;
      await sleep(1000);
    }
    return null;
  }

  /**
   * The SSH restore runs the installed helper's script, and older helpers left FW31 without sshd, so an outdated helper
   * is replaced first and the removal stops if that fails. A helper that does not answer is not checked: the managed
   * restore cannot run through it either, and an earlier attempt may already have removed it.
   */
  private async updateRestoreHelper(access: WagoManagedAccess, signal: AbortSignal): Promise<void> {
    const pattern = new RegExp(`^${MANAGED_HELPER_PROTOCOL}\\n([a-f0-9]{64})\\n`);
    const installed = () =>
      this.connection(access, `inspect ${access.token}`, signal).then((output) => pattern.exec(output)?.[1]);
    let digest: string | undefined;
    try {
      digest = await installed();
    } catch {
      return;
    }
    try {
      const helper = managedHostHelper(await this.desired());
      const current = createHash('sha256').update(helper).digest('hex');
      if (digest === current) return;
      const signature = signInstaller(this.credentials(access).installerPrivateKey, access.token, helper);
      const header = `installer-publish ${access.token} ${current} ${Buffer.byteLength(helper)} ${signature}`;
      if ((await this.connection(access, header, signal, Buffer.from(helper))) !== 'OK\n') throw new Error();
      if ((await installed()) !== current) throw new Error();
    } catch {
      throw decommissionFailure('updating the SSH restore helper');
    }
  }
}
