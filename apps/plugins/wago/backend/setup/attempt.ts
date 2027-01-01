/**
 * One attempt to set a controller up, from whatever state it is in to "done". Running it again is how "Try again" and
 * continuing after a restart work, so every step must be safe to repeat.
 */
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { restoreManagementKey } from '../runtime/managed/key';
import { hardwareIdFor, replacePlaceholderHostKeys } from '../ssh/host-key-replacement';
import { fingerprintLines, isPlaceholderHostKey, scanHostKey, scanKeysOrNone } from '../ssh/host-identity';
import type { ScriptOptions, SshTarget } from '../ssh/session';
import { stockRootPasswordScript } from '../runtime/decommission';
import { runtimeBundleDeliveryScript, runtimeBundleStageScript } from '../runtime/delivery';
import { runtimeBundleAcceptScript, runtimeBundlePreflightScript } from '../runtime/install';
import { WagoAudit } from '../audit/index';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import type { SetupStep } from '../../shared/setup';
import { SETUP_STEPS } from '../../shared/setup';
import type { WagoCommissioningSessionRow } from '../storage';
import { storedPrincipal } from './audit';
import { releaseProfile, type CheckServices } from './check';
import { syncClock } from './clock';
import { enrollmentEnvironment } from './environment';
import { SetupError, setupError } from './failure';
import { FACTORY_LOGIN, openRoot, runOn } from './login';
import {
  ownLogins,
  retainedAccess,
  setupKeyOf,
  setupStep,
  updateSetup,
  VERIFIER_PREFIX,
  type ControllerIdentity,
} from './records';
import { installKeyScript, removeKeyScript, resetScript } from './scripts';
import { prepareScript } from './prepare-script';
import { sleep } from './sleep';

const CONNECT_WAIT_MS = 5 * 60_000;
/** The SSH service may only come back with a restart of the controller. */
const SSH_RETURN_MS = 4 * 60_000;
const RETURN_TRIES = 30;
const POLL_MS = 3_000;

export class Attempt {
  constructor(
    private readonly services: CheckServices,
    private row: WagoCommissioningSessionRow,
    private readonly guard: CommissioningOperationGuard,
  ) {}

  private async patch(patch: Partial<Omit<WagoCommissioningSessionRow, 'id'>>) {
    this.row = await updateSetup(this.services.storage, this.row.id, patch);
  }

  /** The step only moves forwards, also when an attempt starts again after a restart. */
  private async enter(step: SetupStep) {
    await this.guard.assertOwned();
    const reached = SETUP_STEPS.indexOf(setupStep(this.row.progressStep));
    if (SETUP_STEPS.indexOf(step) > reached)
      await this.patch({ progressStep: step, stepStartedAt: new Date().toISOString() });
  }

  private async run(login: SshTarget, script: string, options: Partial<ScriptOptions> = {}): Promise<string> {
    await this.guard.assertOwned();
    return runOn(login, script, { signal: this.guard.signal, ...options });
  }

  private get identity(): ControllerIdentity {
    return { host: this.row.targetHost, fingerprint: this.row.hostKeyFingerprint, setupId: this.row.id };
  }

  /** A root shell through the temporary key, or through access Attraccess kept, which then gets the key first. */
  private async openShell(): Promise<SshTarget> {
    const { context, storage, managed } = this.services;
    const address = this.row.targetHost;
    // A placeholder pin may be out of date when the replacement was interrupted; it identifies nothing anyway.
    if (isPlaceholderHostKey(this.row.hostKeyFingerprint))
      await this.patch({ hostKeyFingerprint: (await scanHostKey(address)).fingerprint });
    const fingerprint = this.row.hostKeyFingerprint;
    const setupKey = setupKeyOf(context, this.row);
    if (!setupKey) throw new SetupError('interrupted-by-update');
    const { retained } = await ownLogins(context, storage, this.identity);
    const login = await openRoot({ host: address, fingerprint, setupKey, retained }, managed, this.guard);
    if ('privateKey' in login.auth) return login;
    await this.patch({ erasedAt: this.row.erasedAt ?? new Date().toISOString() });
    await this.run(login, installKeyScript(restoreManagementKey(setupKey).publicKey));
    return { host: address, fingerprint, user: 'root', auth: { privateKey: setupKey } };
  }

  /** The result of `reach`, which a controller that is just restarting may answer only later. */
  private async returned<T>(reach: () => Promise<T>): Promise<T> {
    const deadline = Date.now() + SSH_RETURN_MS;
    for (let tries = 1; ; tries++)
      try {
        return await reach();
      } catch (error) {
        const away = setupError(error).code === 'controller-unreachable';
        if (!away || tries >= RETURN_TRIES || Date.now() >= deadline || this.guard.signal.aborted) throw error;
        await sleep(POLL_MS * 2, this.guard.signal);
      }
  }

  /** Removes what any earlier setup or management left, and gives the SSH service time to come back. */
  private async reset(login: SshTarget) {
    await this.patch({ erasedAt: this.row.erasedAt ?? new Date().toISOString() });
    await this.run(login, resetScript(), { timeoutMs: 12 * 60_000 });
    await sleep(POLL_MS * 2, this.guard.signal);
    await this.returned(() => this.run(login, 'true\n', { timeoutMs: 30_000 }));
  }

  /** Access from an earlier management is void after the reset; its root password becomes the factory one again. */
  private async dropRetainedAccess(login: SshTarget) {
    const { storage } = this.services;
    const retained = await retainedAccess(storage, this.identity);
    // Only a root password Attraccess itself chose is replaced; one the person knows stays.
    if (retained.length) await this.run(login, stockRootPasswordScript());
    for (const sessionId of [this.row.id, ...retained.map((access) => access.sessionId)])
      await storage.managedAccess.delete({ sessionId });
  }

  private async replacePlaceholderKey(login: SshTarget): Promise<SshTarget> {
    const host = this.row.targetHost;
    const pin = async (key: { fingerprint: string; label: string }) => {
      await this.patch({
        hostKeyFingerprint: key.fingerprint,
        hostKeyType: key.label,
        ...(isPlaceholderHostKey(this.row.hostKeyFingerprint) ? { hardwareId: hardwareIdFor(key.fingerprint) } : {}),
      });
    };
    const replaced = await replacePlaceholderHostKeys(login.fingerprint, {
      runRoot: (script, { timeoutMs }) => this.run(login, script, { timeoutMs }),
      fingerprint: (lines) => fingerprintLines(lines.map((line) => `${host} ${line}`)),
      scan: () => scanKeysOrNone(host),
      sleep: (ms) => sleep(ms, this.guard.signal),
      now: () => Date.now(),
      created: pin,
    }).catch((error) => {
      throw setupError(error, 'host-key-replacement');
    });
    if (!replaced) return login;
    await pin(replaced);
    return { ...login, fingerprint: replaced.fingerprint };
  }

  private async prepare(): Promise<SshTarget> {
    await this.enter('prepare');
    let login = await this.openShell();
    await this.reset(login);
    await this.dropRetainedAccess(login);
    login = await this.replacePlaceholderKey(login);
    const release = await this.services.artifacts.current();
    if (!release) throw new SetupError('runtime-missing');
    const profile = releaseProfile(release);
    await this.run(login, prepareScript(profile), { timeoutMs: 12 * 60_000 });
    await this.run(login, runtimeBundlePreflightScript(release.bytes, '', profile));
    await this.assertClock(login);
    return login;
  }

  private async assertClock(login: SshTarget) {
    await syncClock((script, { timeoutMs }) => this.run(login, script, { timeoutMs })).catch((error) => {
      throw setupError(error, 'clock');
    });
  }

  private async install(login: SshTarget) {
    await this.enter('install');
    const { artifacts, context, managed, storage, wago } = this.services;
    const bundle = await artifacts.acquire().catch(() => {
      throw new SetupError('runtime-missing');
    });
    const profile = releaseProfile(bundle);
    const token = randomBytes(16).toString('hex');
    try {
      await this.patch({ runtimeArtifactDigest: bundle.digest });
      await this.run(login, runtimeBundleStageScript(bundle.image, bundle.bytes, bundle.digest, token, '', profile), {
        file: bundle.path,
        timeoutMs: 30 * 60_000,
      }).catch((error) => {
        throw setupError(error, 'transfer-failed');
      });
    } finally {
      await rm(bundle.directory, { recursive: true, force: true });
    }
    // The credential lives for 15 minutes, so it is issued only now, against a checked clock.
    await this.assertClock(login);
    await this.revokeEnrollment();
    const registered = await storage.controllers.findOne({ where: { hardwareId: this.row.hardwareId } });
    await this.patch({ createdDevice: registered ? (this.row.createdDevice ?? 0) : 1 });
    // A registration of this controller is taken over: it keeps its device, name and configuration.
    if (registered) await wago.releaseRegistration(registered.id, () => this.guard.assertOwned());
    const enrollment = await wago.createEnrollment(this.row.hardwareId, this.row.mqttServerId, () =>
      this.guard.assertOwned(),
    );
    const pairingCode = randomBytes(32).toString('base64url');
    await this.patch({
      enrollmentId: enrollment.id,
      enrollmentExpiresAt: enrollment.expiresAt,
      pairingCode: `${VERIFIER_PREFIX}${context.secrets.encrypt(pairingCode)}`,
    });
    const broker = await context.getMqttServerConfig(this.row.mqttServerId);
    if (!broker) throw new SetupError('mqtt-no-provisioner');
    const { environment, caPem } = enrollmentEnvironment(broker, {
      hardwareId: this.row.hardwareId,
      imageId: bundle.imageId,
      username: enrollment.username,
      password: enrollment.password,
      claimSecret: enrollment.claimSecret,
      pairingCode,
    });
    await this.run(login, runtimeBundleDeliveryScript(bundle.image, environment, caPem, token, '', profile), {
      timeoutMs: 12 * 60_000,
    }).catch((error) => {
      throw setupError(error, 'service-not-started');
    });
    await managed
      .enrol(this.row, (script) => this.run(login, script), this.guard.signal)
      .catch((error) => {
        throw setupError(error, 'secure-access-failed');
      });
  }

  private async waitFor<T>(probe: () => Promise<T | null | false>): Promise<T> {
    for (const deadline = Date.now() + CONNECT_WAIT_MS; Date.now() < deadline;) {
      await this.guard.assertOwned();
      const result = await probe();
      if (result) return result;
      await sleep(POLL_MS, this.guard.signal);
    }
    throw new SetupError('connect-timeout');
  }

  /** Registers the controller once it announces itself, and waits until its live values arrive. */
  private async connect(login: SshTarget): Promise<number> {
    await this.enter('connect');
    const { context, managed, storage, wago } = this.services;
    const since = Date.now();
    const controller = await this.waitFor(async () => {
      const found = await storage.controllers.findOne({ where: { hardwareId: this.row.hardwareId } });
      return found && found.enrollmentId === this.row.enrollmentId && found;
    });
    await managed.bind(this.row.id, controller.id);
    await this.patch({ managementControllerId: controller.id });
    await storage.controllers.update({ id: controller.id }, { controllerModel: this.row.controllerModel });
    const code = context.secrets.decrypt((this.row.pairingCode ?? '').slice(VERIFIER_PREFIX.length));
    const { controllerName, targetHost, mqttServerId } = this.row;
    const claim = () =>
      wago.claim(controller.id, controllerName ?? targetHost, code, mqttServerId, () => this.guard.assertOwned());
    const principal = storedPrincipal(this.row.initiatingPrincipal);
    await (principal ? new WagoAudit(context).run(principal, controller.id, 'claim', {}, claim) : claim());
    await this.patch({ pairingCode: null });
    await this.waitFor(() => managed.live(controller.id, since));
    await this.run(login, runtimeBundleAcceptScript());
    return controller.id;
  }

  /** The enrollment of an earlier attempt. One that cannot be revoked now, such as on a former server, expires. */
  async revokeEnrollment() {
    const { wago, context } = this.services;
    if (this.row.enrollmentId)
      await wago
        .revokeEnrollmentById(this.row.enrollmentId, () => this.guard.assertOwned())
        .catch(() => {
          context.logger.warn(`WAGO setup ${this.row.id}: the unused enrollment could not be revoked.`);
        });
  }

  /** Returns the registered controller's id. */
  async execute(): Promise<number> {
    const { managed, storage, wago } = this.services;
    const access = await storage.managedAccess.get(this.row.id);
    let controllerId = access?.state === 'managed' ? access.controllerId : null;
    if (controllerId) {
      // This instance may not listen to a controller that another one registered.
      await wago.refreshNetworkConnection(controllerId).catch(() => undefined);
    } else {
      const login = await this.prepare();
      await this.install(login);
      controllerId = await this.connect(login);
      await this.run(login, removeKeyScript());
      // Only now does password login end; the controller restores it by itself if the change is not confirmed.
      await managed.secure(this.row.id, this.guard.signal).catch((error) => {
        throw setupError(error, 'secure-access-failed');
      });
    }
    // Securing ends with a restart of the controller: it is ready when its live values arrive again.
    const restarted = Date.now();
    await this.waitFor(() => managed.live(controllerId, restarted));
    await managed.confirmRuntime(controllerId);
    return controllerId;
  }

  /** "Stop setup" after the controller was changed: takes back what was installed and leaves a known login. */
  async undo(): Promise<void> {
    const { context, storage, managed } = this.services;
    const address = this.row.targetHost;
    const fingerprint = this.row.hostKeyFingerprint;
    const setupKey = setupKeyOf(context, this.row);
    // Before anything was erased there is only the temporary key to take away again.
    if (!this.row.erasedAt) {
      if (setupKey)
        await this.run({ host: address, fingerprint, user: 'root', auth: { privateKey: setupKey } }, removeKeyScript());
      return;
    }
    const { retained } = await ownLogins(context, storage, this.identity);
    // A setup of an earlier Attraccess has no key; its controller may still have the factory login.
    // WAGO's public host key does not tell it from another new one, which must not be touched.
    const passwords = setupKey || isPlaceholderHostKey(fingerprint) ? [] : [FACTORY_LOGIN];
    const login = await this.returned(() =>
      openRoot({ host: address, fingerprint, setupKey, retained, passwords }, managed, this.guard),
    );
    await this.reset(login);
    await this.dropRetainedAccess(login);
    // The password just set replaces the one this login used.
    const last = retained && 'password' in login.auth ? { ...login, auth: FACTORY_LOGIN } : login;
    await this.run(last, removeKeyScript());
  }
}
