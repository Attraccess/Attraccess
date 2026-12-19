import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  cc100DeviceTrees,
  cc100IdentityOutput,
  fw28Revisions,
  fw31IdentityOutput,
  fw31OsRelease,
  fw31Revisions,
} from '../fixtures/fw31-identity';
import { WagoService } from '../controllers/service';
import { CONTROLLER_IDENTITY_UNREADABLE } from './controller-support';
import type { DeliveryAttempt } from './delivery/delivery-attempt';
import {
  hardwareIdFor,
  HOST_KEY_REPLACED_STEP,
  HOST_KEY_REPLACEMENT_FAILED,
  HOST_KEY_REPLACEMENT_MISMATCH,
  replacePlaceholderHostKeys,
} from './delivery/host-key-replacement';
import { WAGO_SSH_FAILURE_MESSAGES, WagoSshError } from './delivery/ssh-errors';
import type { RuntimeDeliveryBundle } from './model';
import { WagoCommissioningService } from './service';
import type { WagoCommissioningSession } from './sessions/session.entity';

jest.mock('./delivery/host-key-replacement', () => ({
  ...jest.requireActual('./delivery/host-key-replacement'),
  replacePlaceholderHostKeys: jest.fn(),
}));

const MARKER = 'INJECTED-STDERR-MARKER';
const PLACEHOLDER = 'SHA256:K1WQBPX6U6ANQnylvrza5bAXetM7KtYn6qj/x0PvZhM';
const supportedList = '751-9301, 751-9401, 751-9402 and 751-9403';

function session(): WagoCommissioningSession {
  return {
    id: 7,
    hardwareId: 'cc100-0000000000000000',
    mqttServerId: 1,
    targetHost: '192.168.1.30',
    hostKeyFingerprint: 'SHA256:pinned',
    hostKeyType: 'Ed25519',
    controllerModel: null,
    firmwareBaseline: '31',
    controllerName: 'Boiler room',
    state: 'awaiting_delivery',
    enrollmentExpiresAt: null,
    enrollmentId: null,
    pairingCode: 'opaque',
    initiatingPrincipal: null,
    runtimeArtifactDigest: null,
    codesysState: null,
    deliveryToken: null,
    dockerProvisionToken: null,
    dockerProvisionState: null,
    progressPercent: 0,
    progressStep: 'Identity confirmed',
    progressDetail: '',
    auditLog: '[]',
    failureReason: null,
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  } as unknown as WagoCommissioningSession;
}

const bundle = (models?: readonly string[]): RuntimeDeliveryBundle => ({
  directory: '/nonexistent',
  path: '/nonexistent/bundle.tar',
  bytes: 1024,
  digest: 'a'.repeat(64),
  image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${'a'.repeat(64)}`,
  models,
});

/**
 * Runs the delivery identity step as `deliverWhileLocked` does: `prepareDelivery`, then `failDelivery` with what it
 * threw. The inspection is the first SSH command; every later one, and the preparation and upload, is a write.
 */
async function deliver(inspection: () => Promise<string>, models?: readonly string[], pinned?: string) {
  const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
  const subject = session();
  if (pinned) subject.hostKeyFingerprint = pinned;
  // Records the factory-key replacement's own script; the identity inspection passes through to `sudoRun` below.
  const throughSudoRun = (
    service as unknown as { sudoRunScript: (...args: unknown[]) => Promise<string> }
  ).sudoRunScript.bind(service);
  const sudoRunScript = jest
    .spyOn(service as never, 'sudoRunScript')
    .mockImplementation(((...args: unknown[]) =>
      args[3] === 'reload' ? Promise.resolve('') : throughSudoRun(...args)) as never);
  const sudoRun = jest
    .spyOn(service as never, 'sudoRun')
    .mockImplementationOnce((() => inspection()) as never)
    .mockResolvedValue('' as never);
  const prepareController = jest
    .spyOn(service as never, 'prepareController')
    .mockRejectedValue(new Error('preparation reached') as never);
  const copyTo = jest.spyOn(service as never, 'copyTo').mockResolvedValue(undefined as never);
  jest
    .spyOn(service as never, 'persist')
    .mockImplementation((async (value: WagoCommissioningSession) => value) as never);
  jest.spyOn(service as never, 'assertCurrentRuntimeBundle').mockResolvedValue(undefined as never);
  const attempt: DeliveryAttempt = { enrollmentExpiresAt: null, credentialsTouched: false, safeFailure: 'unset' };
  const error = await service['prepareDelivery'](
    subject,
    { username: 'admin', password: 'hunter2' },
    bundle(models),
    { confirmInstall: true } as never,
    attempt,
  ).then(
    () => null,
    (caught: unknown) => caught,
  );
  const response = error === null ? null : await service['failDelivery'](subject, error, attempt);
  return { subject, response, error, sudoRun, sudoRunScript, prepareController, copyTo };
}

const identity = (output: string) => () => Promise.resolve(`${output}\nCODESYS=inactive\n`);

describe('delivery identity step', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each<[string, string, string | null, string]>([
    [
      'a 751-9402 on FW28',
      cc100IdentityOutput('751-9402', fw28Revisions),
      '751-9402',
      'Firmware 04.06.03(28) found on this 751-9402; 04.09.01(31) or 04.10.06(32) is required. Update the controller firmware, restart it, and start a new commissioning session.',
    ],
    [
      'a 751-9301 on FW28',
      cc100IdentityOutput('751-9301', fw28Revisions),
      '751-9301',
      'Firmware 04.06.03(28) found on this 751-9301; 04.09.01(31) or 04.10.06(32) is required. Update the controller firmware, restart it, and start a new commissioning session.',
    ],
    [
      'a 751-9403 on FW28',
      cc100IdentityOutput('751-9403', fw28Revisions),
      '751-9403',
      'Firmware 04.06.03(28) found on this 751-9403; 04.09.01(31) or 04.10.06(32) is required. Update the controller firmware, restart it, and start a new commissioning session.',
    ],
    [
      'an unrecognised model',
      fw31IdentityOutput(
        fw31OsRelease,
        fw31Revisions,
        'CC100-751-9999\0',
        'wago,stm32mp151-cc100-751_9301-1099\0wago,stm32mp151-cc100\0st,stm32mp151\0',
      ),
      null,
      `Controller model could not be recognised (model 'CC100-751-9999', compatible 'wago,stm32mp151-cc100-751_9301-1099'). Attraccess commissions WAGO CC100 ${supportedList} only.`,
    ],
    [
      'a model string that contradicts the compatible entry',
      fw31IdentityOutput(
        fw31OsRelease,
        fw31Revisions,
        cc100DeviceTrees['751-9301'].model,
        cc100DeviceTrees['751-9403'].compatible,
      ),
      null,
      `Controller model could not be recognised (model 'CC100-751-9301', compatible 'wago,stm32mp151-cc100-751_9301-1018'). Attraccess commissions WAGO CC100 ${supportedList} only.`,
    ],
  ])('refuses %s with its own reason before any write', async (_scenario, output, model, reason) => {
    const result = await deliver(identity(output));
    expect(result.subject.failureReason).toBe(reason);
    expect(result.response?.failureReason).toBe(reason);
    expect(result.subject.state).toBe('delivery_failed');
    expect(result.subject.controllerModel).toBe(model);
    expect(result.sudoRun).toHaveBeenCalledTimes(1);
    expect(result.prepareController).not.toHaveBeenCalled();
    expect(result.copyTo).not.toHaveBeenCalled();
  });

  it('refuses a model the bundled runtime does not list, after recording the model', async () => {
    const result = await deliver(identity(cc100IdentityOutput('751-9403')), ['751-9301']);
    expect(result.subject.failureReason).toBe(
      'The bundled CC100 runtime does not support the 751-9403. Update Attraccess to a release whose runtime supports this model.',
    );
    expect(result.subject.controllerModel).toBe('751-9403');
    expect(result.sudoRun).toHaveBeenCalledTimes(1);
    expect(result.prepareController).not.toHaveBeenCalled();
    expect(result.copyTo).not.toHaveBeenCalled();
  });

  it.each([
    ['751-9401', undefined],
    ['751-9403', ['751-9301', '751-9401', '751-9403']],
  ] as const)('identifies a %s on FW31 and continues to preparation', async (model, models) => {
    const result = await deliver(identity(cc100IdentityOutput(model)), models);
    expect(result.subject.controllerModel).toBe(model);
    expect(result.prepareController).toHaveBeenCalledTimes(1);
    expect(JSON.parse(result.subject.auditLog).map((entry: { event: string }) => entry.event)).toContain(
      'progress: Controller identified',
    );
  });

  it.each([
    ['authentication', new WagoSshError('authentication'), WAGO_SSH_FAILURE_MESSAGES.authentication],
    ['sudo', new WagoSshError('sudo'), WAGO_SSH_FAILURE_MESSAGES.sudo],
    ['host-key change', new WagoSshError('host-key-changed'), WAGO_SSH_FAILURE_MESSAGES['host-key-changed']],
    ['connection loss', new WagoSshError('connection-lost'), WAGO_SSH_FAILURE_MESSAGES['connection-lost']],
    [
      'an unclassified read failure',
      new Error(`Commissioning subprocess failed. ${MARKER}`),
      CONTROLLER_IDENTITY_UNREADABLE,
    ],
  ])('reports a failed identity read through %s with a fixed text', async (_scenario, failure, reason) => {
    const result = await deliver(() => Promise.reject(failure));
    expect(result.subject.failureReason).toBe(reason);
    expect(result.subject.failureReason).not.toContain(MARKER);
    expect(JSON.stringify(result.response)).not.toContain(MARKER);
    expect(JSON.stringify(result.response)).not.toContain('hunter2');
    expect(result.subject.controllerModel).toBeNull();
    expect(result.sudoRun).toHaveBeenCalledTimes(1);
    expect(result.prepareController).not.toHaveBeenCalled();
    expect(result.copyTo).not.toHaveBeenCalled();
  });

  it('reports an unreadable identity (no framing) as unreadable without writing', async () => {
    const result = await deliver(identity(`garbage ${MARKER}`));
    expect(result.subject.failureReason).toBe(CONTROLLER_IDENTITY_UNREADABLE);
    expect(result.subject.controllerModel).toBeNull();
    expect(result.prepareController).not.toHaveBeenCalled();
  });
});

describe('factory host-key replacement during delivery', () => {
  const replace = jest.mocked(replacePlaceholderHostKeys);
  const fresh = { fingerprint: 'SHA256:freshEd25519', family: 'ed25519' as const, label: 'Ed25519' };
  afterEach(() => {
    jest.restoreAllMocks();
    replace.mockReset();
  });

  it('does not log in for it when the pinned key is genuine', async () => {
    const result = await deliver(identity(cc100IdentityOutput('751-9402')));
    expect(replace).not.toHaveBeenCalled();
    expect(result.prepareController).toHaveBeenCalledTimes(1);
  });

  it('pins the created key and its hardware id before preparation, still reaching the old key until the restart', async () => {
    replace.mockImplementation(async (_pinned, ports) => {
      await ports.starting();
      await ports.created(fresh);
      await ports.runRoot('reload', { timeoutMs: 1, maxOutputBytes: 1 });
      return fresh;
    });
    const result = await deliver(identity(cc100IdentityOutput('751-9402')), undefined, PLACEHOLDER);
    expect(replace).toHaveBeenCalledWith(PLACEHOLDER, expect.anything());
    expect(result.sudoRunScript).toHaveBeenCalledWith('192.168.1.30', PLACEHOLDER, expect.anything(), 'reload', {
      timeoutMs: 1,
      maxOutputBytes: 1,
    });
    expect(result.subject.hostKeyFingerprint).toBe(fresh.fingerprint);
    expect(result.subject.hostKeyType).toBe('Ed25519');
    expect(result.subject.hardwareId).toBe(hardwareIdFor(fresh.fingerprint));
    const events = JSON.parse(result.subject.auditLog).map((entry: { event: string }) => entry.event);
    expect(events).toEqual(
      expect.arrayContaining([
        "progress: Replacing the controller's factory SSH key",
        'host_key_created',
        'host_key_replaced',
      ]),
    );
    // A later failure names the checkpoint after the replacement, not the replacement itself.
    expect(events[events.indexOf('host_key_replaced') + 1]).toBe(`progress: ${HOST_KEY_REPLACED_STEP}`);
    expect(result.prepareController).toHaveBeenCalledTimes(1);
    // A later failure is not reported as a failed key replacement.
    expect(result.subject.failureReason).not.toBe(HOST_KEY_REPLACEMENT_FAILED);
  });

  it.each([
    ['a failed replacement', HOST_KEY_REPLACEMENT_FAILED],
    ['an impostor key', HOST_KEY_REPLACEMENT_MISMATCH],
  ])('stops before preparation on %s with its fixed message', async (_scenario, message) => {
    replace.mockRejectedValue(new Error(message));
    const result = await deliver(identity(cc100IdentityOutput('751-9402')), undefined, PLACEHOLDER);
    expect(result.subject.failureReason).toBe(message);
    expect(result.subject.state).toBe('delivery_failed');
    expect(result.prepareController).not.toHaveBeenCalled();
    expect(result.copyTo).not.toHaveBeenCalled();
  });

  it('never shows controller output from a failed replacement', async () => {
    replace.mockRejectedValue(new Error(`dropbearkey: ${MARKER}`));
    const result = await deliver(identity(cc100IdentityOutput('751-9402')), undefined, PLACEHOLDER);
    expect(result.subject.failureReason).toBe(HOST_KEY_REPLACEMENT_FAILED);
    expect(JSON.stringify(result.response)).not.toContain(MARKER);
  });
});
