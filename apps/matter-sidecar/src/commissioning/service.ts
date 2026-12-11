import {
  commissioningSessionSchema,
  type BluetoothCommissioning,
  type CarrierReason,
  type CommissioningFailure,
  type CommissioningProgressPayload,
  type CommissioningSession,
} from '@attraccess/matter-contract';
import { Seconds } from '@matter/main';
import { DclCertificateService, type AttestationFinding } from '@matter/main/protocol';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../api-error';
import { GattCarrierError } from '../ble/gatt-carrier';
import { redactMatterLogs } from '../ble/log-redaction';
import type { FabricManager } from '../fabric/manager';
import type { Logger } from '../logger';
import { recordAttestation, recordNodeId } from '../storage/records';
import { judgeAttestation } from './attestation-policy';
import { deviceMismatch, offeredServiceData, type BluetoothCarriers } from './bluetooth';
import { decodeSetupCode, type DecodedSetupCode } from './code';
import { carrierMayLeave, classifyFailure, errorNames } from './failure';
import { CommissioningCancelledError, createCommissioningFlow, type ProgressStep } from './flow';
import type { AttestationTrust } from './trust';

/** Overall budget of one attempt. Inside the device's own fail-safe limits: the CASE reconnect is capped separately. */
export const DEFAULT_COMMISSIONING_DEADLINE_MS = 5 * 60_000;
/** The longest the first CASE session may take (matter.js allows the device's fail-safe window for it). */
const MAX_CASE_SECONDS = 255;
const MIN_CASE_SECONDS = 30;
/** Time the sidecar waits for the new node to report its structure before it answers `succeeded` anyway. */
const INTERROGATION_WAIT_MS = 30_000;
/** Discovery and PASE: a device that does not answer within this long is not on the network (or the code is wrong). */
const DISCOVERY_TIMEOUT_MS = 60_000;
const KEPT_SESSIONS = 20;
/** How long `close()` waits for aborted sessions to wind down before the fabric manager takes over the wait. */
const CLOSE_WAIT_MS = 10_000;

/** What a Bluetooth session adds to the commission options: discovery over BLE only, and the Wi-Fi network. */
type BluetoothCommissionOptions = {
  discoveryCapabilities: { ble: true };
  wifiNetwork: { wifiSsid: string; wifiCredentials: string };
};

/** Seams for tests. Not reachable from the environment or HTTP. */
export type CommissioningTuning = {
  deadlineMs?: number;
  /** Budget for discovery and PASE (matter.js defaults to 30 s). */
  discoveryTimeoutMs?: number;
  /**
   * Finding types a test accepts as `verified` (the virtual device chains to a matter.js test PAA). Production passes
   * none; see `toleratedFindings` in `attestation-policy`.
   */
  tolerateFindings?: readonly string[];
};

export type CommissioningServiceOptions = {
  manager: FabricManager;
  trust: AttestationTrust;
  logger: Logger;
  allowAttestationOverride: boolean;
  /** Publishes a `commissioning.progress` event. */
  publish: (payload: CommissioningProgressPayload) => void;
  /** Carriers of Bluetooth commissioning. Absent: Bluetooth commissioning is refused. */
  bluetooth?: BluetoothCarriers;
  tuning?: CommissioningTuning;
};

type Running = {
  view: CommissioningSession;
  abort: AbortController;
  override: boolean;
  cancelRequested: boolean;
  deadlineExpired: boolean;
  attestationFailed: boolean;
  /** The sidecar is shutting down; the session ends `interrupted`. */
  interrupted: boolean;
  /** Why the Bluetooth carrier went away, when it did. */
  carrierReason?: CarrierReason;
  findings: string[];
  /** The background run, while it holds the gate. */
  run?: Promise<void>;
};

/** The trust store could not be opened (seed or cache unusable). Reported as a failed attestation. */
class TrustStoreUnavailableError extends Error {}

/**
 * Commissions IP-reachable devices into the Attraccess fabric. One attempt at a time, through the fabric manager's
 * single-flight gate. Sessions live in memory only and hold no secret: the setup code goes into matter.js and nowhere else.
 */
export class CommissioningService {
  readonly #sessions = new Map<string, Running>();
  #closed = false;

  constructor(private readonly options: CommissioningServiceOptions) {}

  /**
   * Shutdown: refuses new sessions and aborts the running ones, which end `interrupted`. Waits a bounded time for them
   * to release the gate; the fabric manager's own close waits for whatever is left.
   */
  close(): Promise<void> {
    this.#closed = true;
    return this.interrupt();
  }

  /** Aborts the running sessions, which end `interrupted`: the sidecar is shutting down or Matter is being paused. */
  async interrupt(): Promise<void> {
    const runs: Promise<void>[] = [];
    for (const session of this.#sessions.values()) {
      if (session.view.state !== 'pending' && session.view.state !== 'running') continue;
      session.interrupted = true;
      session.abort.abort();
      if (session.run) runs.push(session.run);
    }
    if (runs.length === 0) return;
    let timer: NodeJS.Timeout | undefined;
    const bound = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CLOSE_WAIT_MS);
      timer.unref();
    });
    await Promise.race([Promise.allSettled(runs), bound]);
    clearTimeout(timer);
  }

  get(sessionId: string): CommissioningSession {
    return this.#find(sessionId).view;
  }

  cancel(sessionId: string): CommissioningSession {
    const session = this.#find(sessionId);
    if (session.view.state === 'pending' || session.view.state === 'running') {
      session.cancelRequested = true;
      session.abort.abort();
    }
    return session.view;
  }

  /**
   * Starts a session and returns it at once; the run continues in the background and reports by events. A Bluetooth
   * session waits for the plugin to attach its carrier on the BLE channel. Its Wi-Fi credentials stay in this call's
   * closure, go into matter.js and are dropped when the run ends: the session never holds them.
   */
  start(request: {
    setupCode: string;
    attestationOverride?: { confirmed: true };
    bluetooth?: BluetoothCommissioning;
  }): CommissioningSession {
    if (this.#closed) throw new ApiError('sidecar_unavailable', 'The Matter sidecar is shutting down.');
    const override = request.attestationOverride?.confirmed === true;
    if (override && !this.options.allowAttestationOverride) {
      throw new ApiError(
        'attestation_override_disabled',
        'The attestation override is not enabled on this sidecar (MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE).',
      );
    }
    const status = this.options.manager.status();
    if (status.state === 'uninitialized') throw new ApiError('fabric_absent', 'There is no fabric to commission into.');
    const { bluetooth } = request;
    if (bluetooth && !this.options.bluetooth) {
      throw new ApiError('unsupported_capability', 'This sidecar does not commission over Bluetooth.');
    }
    const session = this.#create(override, bluetooth ? 'bluetooth' : 'network');
    const decoded = decodeSetupCode(request.setupCode, bluetooth ? 'ble' : 'network');
    if (!decoded) {
      this.#fail(session, { code: 'invalid_code' });
      return session.view;
    }
    if (bluetooth && deviceMismatch(bluetooth.device, decoded)) {
      this.#fail(session, { code: 'wrong_device' });
      return session.view;
    }
    try {
      // Throws `busy` at once when a creation, removal, share or commissioning holds the gate.
      session.run = this.options.manager
        .beginExclusive(() =>
          bluetooth ? this.#runBluetooth(session, decoded, bluetooth) : this.#run(session, decoded),
        )
        .catch(() => this.#fail(session, { code: 'internal' }));
    } catch (error) {
      this.#sessions.delete(session.view.sessionId);
      throw this.#busyWithSession(error);
    }
    return session.view;
  }

  /**
   * A `busy` refusal names the session that holds the gate, when it is a commissioning one. The plugin may have
   * restarted and lost it: it can then cancel that session by its ID (a non-secret) and start again.
   */
  #busyWithSession(error: unknown): unknown {
    if (!(error instanceof ApiError) || error.code !== 'busy') return error;
    const active = [...this.#sessions.values()].find(
      (entry) => entry.view.state === 'pending' || entry.view.state === 'running',
    );
    return active ? new ApiError('busy', error.message, { sessionId: active.view.sessionId }) : error;
  }

  #find(sessionId: string): Running {
    const session = this.#sessions.get(sessionId);
    if (!session) throw new ApiError('not_found', 'There is no such commissioning session.');
    return session;
  }

  #create(override: boolean, transport: 'network' | 'bluetooth'): Running {
    const now = new Date().toISOString();
    const session: Running = {
      view: {
        sessionId: randomUUID(),
        transport,
        state: 'pending',
        step: null,
        nodeId: null,
        outcome: 'requested',
        failure: null,
        attestation: null,
        attestationOverrideAllowed: this.options.allowAttestationOverride,
        startedAt: now,
        updatedAt: now,
        finishedAt: null,
      },
      abort: new AbortController(),
      override,
      cancelRequested: false,
      deadlineExpired: false,
      attestationFailed: false,
      interrupted: false,
      findings: [],
    };
    this.#sessions.set(session.view.sessionId, session);
    this.#prune();
    return session;
  }

  /** Keeps the most recent sessions; a running one is never dropped. */
  #prune() {
    for (const [id, session] of this.#sessions) {
      if (this.#sessions.size <= KEPT_SESSIONS) return;
      if (session.view.state === 'succeeded' || session.view.state === 'failed') this.#sessions.delete(id);
    }
  }

  #update(session: Running, patch: Partial<Omit<CommissioningSession, 'sessionId'>>) {
    const { view } = session;
    if (view.state === 'succeeded' || view.state === 'failed') return;
    Object.assign(view, patch, { updatedAt: new Date().toISOString() });
    const parsed = commissioningSessionSchema.safeParse(view);
    if (!parsed.success)
      this.options.logger('error', 'commissioning session is invalid', { sessionId: view.sessionId });
    try {
      this.options.publish({
        sessionId: view.sessionId,
        step: view.step,
        state: view.state,
        nodeId: view.nodeId,
        failure: view.failure,
      });
    } catch {
      // A broken event stream never fails commissioning.
    }
  }

  #step(session: Running, step: ProgressStep) {
    if (session.abort.signal.aborted) throw new CommissioningCancelledError();
    this.#update(session, { state: 'running', step, outcome: 'accepted' });
  }

  #fail(session: Running, failure: CommissioningFailure) {
    const finishedAt = new Date().toISOString();
    this.#update(session, { state: 'failed', outcome: 'failed', failure, finishedAt });
    // `#update` ignores a finished session, so a late call cannot overwrite the first outcome.
    this.options.logger('info', 'commissioning failed', { sessionId: session.view.sessionId, code: failure.code });
  }

  /**
   * A Bluetooth session: waits for its carrier, offers the device to matter.js's BLE scanner and commissions it with the
   * Wi-Fi credentials. The carrier is released and the device withdrawn whatever happens.
   */
  async #runBluetooth(session: Running, code: DecodedSetupCode, bluetooth: BluetoothCommissioning): Promise<void> {
    const carriers = this.options.bluetooth;
    if (!carriers) throw new ApiError('unsupported_capability', 'Bluetooth commissioning is not available.');
    const forget = redactMatterLogs([bluetooth.wifi.ssid, bluetooth.wifi.passphrase]);
    let withdraw: (() => Promise<void>) | undefined;
    try {
      await this.#run(session, code, async () => {
        const carrier = await carriers.waitFor(session.view.sessionId, session.abort.signal);
        this.#update(session, { state: 'running', step: 'connecting_ble', outcome: 'accepted' });
        const onLost = (reason: CarrierReason) => {
          session.carrierReason ??= reason;
          // Before the device joined Wi-Fi a lost carrier ends the attempt at once; afterwards the device may leave
          // Bluetooth on its own and is reached over the network.
          if (!carrierMayLeave(session.view.step)) session.abort.abort();
        };
        carrier.onLost(onLost);
        // The carrier may have been lost between its attach and this listener: matter.js would otherwise retry it
        // until its discovery timeout.
        const lostAlready = carrier.lostReason;
        if (lostAlready) {
          onLost(lostAlready);
          throw new GattCarrierError(lostAlready);
        }
        withdraw = carriers.offer(session.view.sessionId, carrier, offeredServiceData(bluetooth.device, code));
        return {
          discoveryCapabilities: { ble: true },
          wifiNetwork: { wifiSsid: bluetooth.wifi.ssid, wifiCredentials: bluetooth.wifi.passphrase },
        };
      });
    } finally {
      if (withdraw) await withdraw();
      else carriers.end(session.view.sessionId);
      forget();
    }
  }

  async #run(
    session: Running,
    code: DecodedSetupCode,
    prepare?: () => Promise<BluetoothCommissionOptions>,
  ): Promise<void> {
    const { manager, tuning } = this.options;
    const deadlineMs = tuning?.deadlineMs ?? DEFAULT_COMMISSIONING_DEADLINE_MS;
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      session.deadlineExpired = true;
      session.abort.abort();
    }, deadlineMs);
    timer.unref();
    try {
      const controller = manager.controller;
      if (!controller) throw new ApiError('sidecar_unavailable', 'The Matter controller is not running.');
      this.#update(session, { state: 'running', step: 'discovering', outcome: 'accepted' });
      const trust = await this.#trustService(session);
      const node = controller.serverNode;
      node.env.set(DclCertificateService, trust);
      // Bluetooth: the carrier is attached and the device offered; the commission options say how to reach it.
      const transportOptions: Partial<BluetoothCommissionOptions> = prepare ? await prepare() : {};
      const caseSeconds = Math.max(
        MIN_CASE_SECONDS,
        Math.min(MAX_CASE_SECONDS, Math.floor((deadlineMs - (Date.now() - startedAt)) / 1000) - 30),
      );
      const peer = await node.peers.commission({
        ...code,
        ...transportOptions,
        timeout: Seconds(Math.ceil((tuning?.discoveryTimeoutMs ?? DISCOVERY_TIMEOUT_MS) / 1000)),
        abort: session.abort.signal,
        caseConnectionTimeout: Seconds(caseSeconds),
        commissioningFlowImpl: createCommissioningFlow({
          onPaseEstablished: () => this.#step(session, 'pase'),
          onStep: (step) => this.#step(session, step),
          onAttestationPassed: () => {
            if (session.view.attestation === null || session.view.attestation.status === 'verified') {
              this.#update(session, {
                attestation: { status: 'verified', findings: session.view.attestation?.findings ?? [] },
              });
            }
          },
        }),
        onAttestationFailure: (findings) => this.#judgeAttestation(session, findings),
      });
      const nodeId = String(peer.state.commissioning.peerAddress?.nodeId);
      this.#update(session, { step: 'interrogating', nodeId });
      await this.#waitUntilKnown(peer, session.abort.signal);
      await this.#finish(session, nodeId);
    } catch (error) {
      // Class names only: an error message could carry whatever matter.js put in it.
      this.options.logger('info', 'commissioning error', {
        sessionId: session.view.sessionId,
        errors: errorNames(error),
      });
      this.#fail(
        session,
        classifyFailure(error, {
          step: session.view.step,
          cancelRequested: session.cancelRequested,
          deadlineExpired: session.deadlineExpired,
          attestationFailed: session.attestationFailed,
          interrupted: session.interrupted,
          attestationFindings: session.findings,
          bluetooth: session.view.transport === 'bluetooth',
          carrierReason: session.carrierReason,
        }),
      );
    } finally {
      clearTimeout(timer);
      this.options.manager.controller?.serverNode.env.delete(DclCertificateService);
    }
  }

  /**
   * The trust store. When it cannot be opened (the bundled seed or the cache is unusable) attestation cannot be
   * checked, so the attempt fails as a failed attestation, never as `internal`.
   */
  async #trustService(session: Running): Promise<DclCertificateService> {
    try {
      return await this.options.trust.service();
    } catch {
      this.options.logger('error', 'the attestation trust store is unavailable', { sessionId: session.view.sessionId });
      session.attestationFailed = true;
      session.findings = ['DclServiceUnavailable'];
      this.#update(session, { attestation: { status: 'failed', findings: session.findings } });
      throw new TrustStoreUnavailableError();
    }
  }

  /** Strict policy (see `attestation-policy`): blocking findings fail unless this session carries the confirmed override. */
  #judgeAttestation(session: Running, findings: AttestationFinding[]): boolean {
    const judgment = judgeAttestation(findings, {
      override: session.override,
      tolerated: this.options.tuning?.tolerateFindings,
    });
    session.findings = judgment.findings;
    this.#update(session, { attestation: { status: judgment.status, findings: judgment.findings } });
    if (judgment.status === 'overridden') {
      this.options.logger('warn', 'attestation failed; continuing because the override was confirmed', {
        sessionId: session.view.sessionId,
        findings: judgment.blocking,
      });
    }
    if (judgment.status !== 'failed') return true;
    session.attestationFailed = true;
    return false;
  }

  async #finish(session: Running, nodeId: string) {
    const { manager } = this.options;
    await recordNodeId(manager.backend, nodeId);
    // `inventory.*` reads it back as the node's attestation.
    await recordAttestation(manager.backend, nodeId, {
      status: session.view.attestation?.status === 'overridden' ? 'unverified' : 'verified',
      checkedAt: new Date().toISOString(),
    });
    manager.announce();
    this.#update(session, {
      state: 'succeeded',
      step: 'completed',
      outcome: 'reported',
      nodeId,
      finishedAt: new Date().toISOString(),
    });
    this.options.logger('info', 'commissioning succeeded', { sessionId: session.view.sessionId });
  }

  /** The node is in the fabric; give it a moment to report its structure so the inventory is ready. Never fails the session. */
  async #waitUntilKnown(peer: { lifecycle: { isOnline: boolean } }, signal: AbortSignal) {
    const deadline = Date.now() + INTERROGATION_WAIT_MS;
    while (!peer.lifecycle.isOnline && Date.now() < deadline && !signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
