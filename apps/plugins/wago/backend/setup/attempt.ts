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
import { WAGO_STOCK_ROOT_PASSWORD, stockRootPasswordScript } from '../runtime/decommission';
import { runtimeBundleDeliveryScript, runtimeBundleStageScript } from '../runtime/delivery';
import { runtimeBundleAcceptScript, runtimeBundlePreflightScript } from '../runtime/install';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import type { SetupStep } from '../../shared/setup';
import { SETUP_STEPS } from '../../shared/setup';
import type { WagoCommissioningSessionRow } from '../storage';
import { releaseProfile, type CheckServices } from './check';
import { commissionClock } from './clock';
import { enrollmentEnvironment } from './environment';
import { SetupError, setupError } from './failure';
import { openRoot, runOn } from './login';
import { ownLogins, retainedAccess, setupStep, updateSetup, VERIFIER_PREFIX } from './records';
import { installKeyScript, removeKeyScript, resetScript } from './scripts';
import { prepareScript } from './prepare-script';

const CONNECT_WAIT_MS = 5 * 60_000;
const POLL_MS = 3_000;

export const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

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

  private secret(value: string): string {
    return this.services.context.secrets.decrypt(value);
  }

  /** A root shell through the temporary key, installing it first. */
  private async openShell(): Promise<SshTarget> {
    const { context, storage, managed } = this.services;
    const address = this.row.targetHost;
    // A placeholder pin may be out of date when the replacement was interrupted; it identifies nothing anyway.
    if (isPlaceholderHostKey(this.row.hostKeyFingerprint))
      await this.patch({ hostKeyFingerprint: (await scanHostKey(address)).fingerprint });
    const fingerprint = this.row.hostKeyFingerprint;
    if (!this.row.setupKey) throw new SetupError('interrupted-by-update');
    const setupKey = this.secret(this.row.setupKey);
    const { retained } = await ownLogins(context, storage, address, fingerprint);
    const login = await openRoot({ host: address, fingerprint, setupKey, retained }, managed, this.guard);
    if ('privateKey' in login.auth) return login;
    await this.patch({ erasedAt: this.row.erasedAt ?? new Date().toISOString() });
    await this.run(login, installKeyScript(restoreManagementKey(setupKey).publicKey));
    return { host: address, fingerprint, user: 'root', auth: { privateKey: setupKey } };
  }

  /** Removes what any earlier setup or management left, and gives the SSH service time to come back. */
  private async reset(login: SshTarget) {
    await this.patch({ erasedAt: this.row.erasedAt ?? new Date().toISOString() });
    await this.run(login, resetScript(), { timeoutMs: 12 * 60_000 });
    for (let tries = 0; ; tries++) {
      await sleep(POLL_MS * 2, this.guard.signal);
      try {
        await this.run(login, 'true\n', { timeoutMs: 30_000 });
        return;
      } catch (error) {
        if (tries >= 10 || this.guard.signal.aborted) throw error;
      }
    }
  }

  /** Access from an earlier management is void after the reset; its root password becomes the factory one again. */
  private async dropRetainedAccess(login: SshTarget) {
    const { storage } = this.services;
    const retained = await retainedAccess(storage, this.row.targetHost, this.row.hostKeyFingerprint);
    if (!retained.length) return;
    await this.run(login, stockRootPasswordScript());
    for (const access of retained) await storage.managedAccess.delete({ sessionId: access.sessionId });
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
      starting: async () => undefined,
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
    return login;
  }

  private async assertClock(login: SshTarget) {
    const clock = await commissionClock(
      (script, { timeoutMs }) => this.run(login, script, { timeoutMs }),
      true,
      async () => undefined,
    ).catch((error) => {
      throw setupError(error, 'clock');
    });
    if (!['within-tolerance', 'synchronized'].includes(clock.result)) throw new SetupError('clock');
  }

  private async install(login: SshTarget) {
    await this.enter('install');
    const { artifacts, context, managed, storage, wago } = this.services;
    const bundle = await artifacts.acquire().catch(() => {
      throw new SetupError('runtime-missing');
    });
    const profile = releaseProfile(bundle);
    const token = randomBytes(16).toString('hex');
    await this.patch({ deliveryToken: token, runtimeArtifactDigest: bundle.digest });
    try {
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
    // A registration of this controller is taken over: it keeps its device, name and configuration.
    if (registered) await storage.controllers.update({ id: registered.id }, { trustState: 'untrusted' });
    await this.patch({ createdDevice: this.row.createdDevice ?? (registered ? 0 : 1) });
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
    await wago.claim(
      controller.id,
      this.row.controllerName ?? this.row.targetHost,
      code,
      this.row.mqttServerId,
      () => this.guard.assertOwned(),
      { automatic: true },
    );
    await this.patch({ pairingCode: null });
    await this.waitFor(() => managed.live(controller.id, since));
    await this.run(login, runtimeBundleAcceptScript());
    return controller.id;
  }

  async revokeEnrollment() {
    const { wago } = this.services;
    if (this.row.enrollmentId) await wago.revokeEnrollmentById(this.row.enrollmentId, () => this.guard.assertOwned());
  }

  /** Returns the registered controller's id. */
  async execute(): Promise<number> {
    const { managed, storage } = this.services;
    const access = await storage.managedAccess.get(this.row.id);
    let controllerId = access?.state === 'managed' ? access.controllerId : null;
    if (!controllerId) {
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
    // Before anything was erased there is only the temporary key to take away again.
    if (!this.row.erasedAt) {
      if (this.row.setupKey) {
        const login = {
          host: address,
          fingerprint,
          user: 'root',
          auth: { privateKey: this.secret(this.row.setupKey) },
        };
        await this.run(login, removeKeyScript());
      }
      return;
    }
    const setupKey = this.row.setupKey ? this.secret(this.row.setupKey) : null;
    const { retained } = await ownLogins(context, storage, address, fingerprint);
    const login = await openRoot({ host: address, fingerprint, setupKey, retained }, managed, this.guard);
    await this.run(login, resetScript(), { timeoutMs: 12 * 60_000 });
    await sleep(POLL_MS * 2, this.guard.signal);
    // Only a root password Attraccess itself chose is replaced; one the person knows stays.
    if ((await retainedAccess(storage, address, fingerprint)).length) {
      await this.run(login, stockRootPasswordScript());
      await this.run({ ...login, user: 'root', auth: { password: WAGO_STOCK_ROOT_PASSWORD } }, 'true\n');
      for (const access of await retainedAccess(storage, address, fingerprint))
        await storage.managedAccess.delete({ sessionId: access.sessionId });
    }
    await this.run(login, removeKeyScript());
  }
}
