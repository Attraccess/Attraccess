/**
 * How Attraccess gets back into a controller it set up: one root key per controller, password login off, and a random
 * root password kept for the local console. Both are stored encrypted with the controller's host key.
 */
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomBytes, randomUUID } from 'node:crypto';
import hardenScript from '../scripts/harden.sh';
import { sleep } from '../setup/sleep';
import { shellQuote } from '../ssh/quote';
import { hostKeyReloadScript } from '../ssh/host-key-replacement';
import { ControllerCommandError, runScript, sendLine, type SshTarget } from '../ssh/session';
import { WagoSshError } from '../ssh/ssh-errors';
import { openWagoStorage, type WagoManagedAccessRow } from '../storage';
import { generateManagementKey } from './key';

/** Marks Attraccess's permanent key in root's `authorized_keys`. */
export const KEY_COMMENT = 'attraccess-access';
export const FACTORY_PASSWORD = 'wago';

const LOGIN_TIMEOUT_MS = 45_000;
/** Long enough for the controller to restart when its SSH service does not come back by itself. */
const RESTART_WAIT_MS = 6 * 60_000;
const LOOK_EVERY_MS = 3_000;

export interface AccessSecrets {
  hardwareId: string;
  privateKey: string;
  rootPassword: string;
  /** Set for access from before storage version 6: a restricted account that can still hand root login back. */
  restrictedToken?: string;
}

/** Access that updates and connection changes work with. Anything else needs "Set up again". */
export const isReady = (row: Pick<WagoManagedAccessRow, 'state'> | null | undefined) => row?.state === 'root-key';

/** False when the login is refused; any other failure says nothing about the login and is thrown. */
export async function loginAccepted(target: SshTarget, signal?: AbortSignal): Promise<boolean> {
  try {
    await runScript(target, 'true\n', { timeoutMs: LOGIN_TIMEOUT_MS, signal });
    return true;
  } catch (error) {
    if (error instanceof WagoSshError && error.failure === 'authentication') return false;
    throw error;
  }
}

/** Waits for an SSH service that is restarting to answer the way `probe` expects. */
async function eventually(probe: () => Promise<boolean>, signal?: AbortSignal): Promise<boolean> {
  for (const deadline = Date.now() + RESTART_WAIT_MS; ;) {
    signal?.throwIfAborted();
    try {
      if (await probe()) return true;
    } catch (error) {
      if (!(error instanceof WagoSshError || error instanceof ControllerCommandError)) throw error;
    }
    if (Date.now() >= deadline) return false;
    await (signal ? sleep(LOOK_EVERY_MS, signal) : new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS)));
  }
}

@Injectable()
export class WagoAccessService {
  constructor(@Inject(Symbol.for('attraccess.plugin.context')) private readonly context: PluginContext) {}

  private get rows() {
    return openWagoStorage(this.context).managedAccess;
  }

  latest(controllerId: number): Promise<WagoManagedAccessRow | null> {
    return this.rows.findOne({ where: { controllerId }, orderBy: [{ field: 'sessionId', direction: 'desc' }] });
  }

  /** The stored secrets, or null when this server cannot read them any more. */
  secrets(row: WagoManagedAccessRow): AccessSecrets | null {
    try {
      const value = JSON.parse(this.context.secrets.decrypt(row.encryptedCredentials)) as Record<string, string>;
      const rootPassword = value.rootPassword ?? value.recoveryPassword;
      if (!value.privateKey || !rootPassword) return null;
      return {
        hardwareId: value.hardwareId,
        privateKey: value.privateKey,
        rootPassword,
        ...(value.token ? { restrictedToken: value.token } : {}),
      };
    } catch {
      return null;
    }
  }

  /**
   * A root login through the kept access, or null when it no longer opens the controller. Access from before storage
   * version 6 first asks its restricted account to allow root password login again.
   */
  async open(row: WagoManagedAccessRow, host: string, signal?: AbortSignal): Promise<SshTarget | null> {
    const secrets = this.secrets(row);
    if (!secrets) return null;
    const target = (user: string, auth: SshTarget['auth']): SshTarget => ({
      host,
      fingerprint: row.fingerprint,
      user,
      auth,
    });
    const key = target('root', { privateKey: secrets.privateKey });
    const password = target('root', { password: secrets.rootPassword });
    if (!secrets.restrictedToken) {
      if (await loginAccepted(key, signal)) return key;
      return (await loginAccepted(password, signal)) ? password : null;
    }
    if (await loginAccepted(password, signal)) return password;
    const restricted = target('attraccess', { privateKey: secrets.privateKey });
    try {
      await sendLine(restricted, `access-restore ${secrets.restrictedToken}`, { timeoutMs: 3 * 60_000, signal });
    } catch (error) {
      // The account is gone or refuses: then only a password somebody enters gets in.
      if (error instanceof WagoSshError && error.failure === 'authentication') return null;
      if (error instanceof ControllerCommandError) return null;
      throw error;
    }
    return (await eventually(() => loginAccepted(password, signal), signal)) ? password : null;
  }

  /**
   * The last step of a setup, over its temporary login: stores the new key and password first, installs them, ends
   * password login and proves both.
   */
  async harden(
    session: { id: number; targetHost: string; hostKeyFingerprint: string; hardwareId: string },
    controllerId: number,
    login: SshTarget,
    signal?: AbortSignal,
  ): Promise<SshTarget> {
    const key = generateManagementKey();
    const password = randomBytes(24).toString('base64url');
    await this.rows.delete({ sessionId: session.id });
    await this.rows.insert({
      sessionId: session.id,
      controllerId,
      host: session.targetHost,
      fingerprint: session.hostKeyFingerprint,
      state: 'hardening',
      encryptedCredentials: this.context.secrets.encrypt(
        JSON.stringify({ hardwareId: session.hardwareId, privateKey: key.privateKey, rootPassword: password }),
      ),
    });
    const vars = { public_key: key.publicKey, password, comment: KEY_COMMENT, root: '' };
    const assignments = Object.entries(vars).map(([name, value]) => `${name}=${shellQuote(value)}\n`);
    await runScript(login, `${assignments.join('')}${hardenScript}${hostKeyReloadScript()}`, {
      timeoutMs: 2 * 60_000,
      signal,
    });
    const permanent: SshTarget = { ...login, user: 'root', auth: { privateKey: key.privateKey } };
    // The password the setup knows must be refused by the restarted service, and the key accepted.
    const secured = await eventually(async () => {
      if (!(await loginAccepted(permanent, signal))) return false;
      return !(await loginAccepted({ ...permanent, auth: { password } }, signal));
    }, signal);
    if (!secured) throw new Error('SSH access could not be secured');
    await this.rows.update({ sessionId: session.id }, { state: 'root-key' });
    return permanent;
  }

  /** The root password of the controller, for its local console. Every read is audited. */
  async rootPassword(controllerId: number, principal: PluginAuditPrincipal): Promise<{ password: string }> {
    const row = await this.latest(controllerId);
    const secrets = row && this.secrets(row);
    if (!row || !secrets) throw new NotFoundException('No root password is stored for this controller.');
    const operationId = randomUUID();
    const receipt = (outcome: 'attempted' | 'succeeded') =>
      this.context.audit.record({
        action: 'wago.commissioning.root_recovery',
        operationId,
        principal,
        outcome,
        subject: { type: 'wago.commissioning', id: row.sessionId },
        details: {},
      });
    // Never disclosed without a durable record of it.
    if ((await receipt('attempted')).status !== 'recorded')
      throw new ConflictException('The audit log is unavailable. Try again later.');
    await receipt('succeeded');
    return { password: secrets.rootPassword };
  }
}
