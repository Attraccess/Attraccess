import { classifyFailure, carrierMayLeave, type FailureContext } from './failure';

// A real class per name: matter.js errors are matched by class name along the prototype chain.
const errorOf = (name: string, extra: Partial<Error> & { errors?: unknown[] } = {}) => {
  const holder = { [name]: class extends Error {} }[name];
  return Object.assign(new holder('boom'), extra);
};

const bluetooth = (overrides: Partial<FailureContext> = {}): FailureContext => ({
  step: 'pase',
  cancelRequested: false,
  deadlineExpired: false,
  attestationFailed: false,
  interrupted: false,
  attestationFindings: [],
  bluetooth: true,
  ...overrides,
});

describe('classifyFailure over Bluetooth', () => {
  it('reports the device network and Wi-Fi outcomes', () => {
    expect(classifyFailure(errorOf('NetworkUnsupportedError'), bluetooth({ step: 'network_setup' }))).toEqual({
      code: 'network_unsupported',
    });
    const wifi = errorOf('CommissioningError', { cause: errorOf('WifiNetworkSetupFailedError') });
    expect(classifyFailure(wifi, bluetooth({ step: 'network_setup' }))).toEqual({ code: 'wifi_failed' });
  });

  it('reports a cancel as cancelled although the cancel took the carrier down first', () => {
    // The plugin ends the relay or reader session on cancel; the carrier error then surfaces before the abort.
    for (const [name, step, carrierReason] of [
      ['GattCarrierError', 'connecting_ble', 'browser_gone'],
      ['CarrierUnavailableError', null, undefined],
      ['BleDisconnectedError', 'pase', 'disconnected'],
    ] as const) {
      expect(
        classifyFailure(
          errorOf(name),
          bluetooth({ step, cancelRequested: true, ...(carrierReason ? { carrierReason } : {}) }),
        ),
      ).toEqual({ code: 'cancelled' });
    }
  });

  it('reports a carrier that never reached the device as carrier_unavailable, with its reason', () => {
    expect(classifyFailure(errorOf('CarrierUnavailableError'), bluetooth({ step: null }))).toEqual({
      code: 'carrier_unavailable',
      carrierReason: 'carrier_error',
    });
    expect(
      classifyFailure(errorOf('AbortedError'), bluetooth({ step: 'discovering', carrierReason: 'reader_busy' })),
    ).toEqual({
      code: 'carrier_unavailable',
      carrierReason: 'reader_busy',
    });
    expect(
      classifyFailure(errorOf('AbortedError'), bluetooth({ step: 'connecting_ble', carrierReason: 'out_of_range' })),
    ).toEqual({ code: 'carrier_unavailable', carrierReason: 'out_of_range' });
    // A carrier error without a recorded reason failed the connect before the loss was seen.
    expect(classifyFailure(errorOf('GattCarrierError'), bluetooth({ step: null }))).toEqual({
      code: 'carrier_unavailable',
      carrierReason: 'carrier_error',
    });
  });

  it('reports a link lost before the network step as ble_disconnected', () => {
    expect(
      classifyFailure(errorOf('AbortedError'), bluetooth({ step: 'connecting_ble', carrierReason: 'disconnected' })),
    ).toEqual({
      code: 'ble_disconnected',
      carrierReason: 'disconnected',
    });
    expect(
      classifyFailure(errorOf('AbortedError'), bluetooth({ step: 'pase', carrierReason: 'browser_gone' })),
    ).toEqual({
      code: 'ble_disconnected',
      carrierReason: 'browser_gone',
    });
    expect(classifyFailure(errorOf('BleDisconnectedError'), bluetooth({ step: 'attestation' }))).toEqual({
      code: 'ble_disconnected',
    });
  });

  it('leaves a wrong passcode, a refused attestation, and losses after the network step, to the common classification', () => {
    expect(classifyFailure(errorOf('PasscodeMismatchError'), bluetooth({ carrierReason: 'disconnected' }))).toEqual({
      code: 'pase_failed',
    });
    // The controller closes the link after refusing the device: the loss that follows is not the cause.
    const refused = errorOf('CommissioningError', { cause: errorOf('DeviceAttestationError') });
    expect(classifyFailure(refused, bluetooth({ step: 'attestation', carrierReason: 'disconnected' }))).toEqual({
      code: 'attestation_failed',
      attestationFindings: [],
    });
    expect(
      classifyFailure(
        errorOf('BleChannelClosedError'),
        bluetooth({ step: 'attestation', attestationFailed: true, carrierReason: 'browser_gone' }),
      ),
    ).toEqual({ code: 'attestation_failed', attestationFindings: [] });
    expect(
      classifyFailure(
        errorOf('OperativeConnectionFailedError'),
        bluetooth({ step: 'case', carrierReason: 'disconnected' }),
      ),
    ).toEqual({
      code: 'case_failed',
    });
  });

  it('lets cancel and shutdown win over the carrier', () => {
    expect(
      classifyFailure(errorOf('AbortedError'), bluetooth({ cancelRequested: true, carrierReason: 'disconnected' })),
    ).toEqual({ code: 'cancelled' });
    expect(
      classifyFailure(errorOf('AbortedError'), bluetooth({ interrupted: true, carrierReason: 'disconnected' })),
    ).toEqual({
      code: 'interrupted',
    });
  });

  it('reports the deadline as timeout although the deadline abort took the carrier down first', () => {
    // The deadline aborts the session: an aborted connect loses the carrier (`carrier_error`), and after PASE the
    // carrier closing on the abort reports `disconnected`. Neither is the cause.
    expect(
      classifyFailure(
        errorOf('GattCarrierError'),
        bluetooth({ step: 'connecting_ble', deadlineExpired: true, carrierReason: 'carrier_error' }),
      ),
    ).toEqual({ code: 'timeout' });
    expect(
      classifyFailure(errorOf('CarrierUnavailableError'), bluetooth({ step: null, deadlineExpired: true })),
    ).toEqual({ code: 'timeout' });
    expect(
      classifyFailure(
        errorOf('BleDisconnectedError'),
        bluetooth({ step: 'attestation', deadlineExpired: true, carrierReason: 'disconnected' }),
      ),
    ).toEqual({ code: 'timeout' });
    // Cancel and shutdown still win over the deadline.
    expect(
      classifyFailure(errorOf('AbortedError'), bluetooth({ deadlineExpired: true, cancelRequested: true })),
    ).toEqual({ code: 'cancelled' });
    expect(classifyFailure(errorOf('AbortedError'), bluetooth({ deadlineExpired: true, interrupted: true }))).toEqual({
      code: 'interrupted',
    });
  });

  it('classifies a timed-out PASE before the PASE step by its own error, not as a lost link', () => {
    // matter.js closes the channel itself when PASE gets no answer; that deliberate close records no carrier reason.
    expect(
      classifyFailure(errorOf('PairRetransmissionLimitReachedError'), bluetooth({ step: 'connecting_ble' })),
    ).toEqual({ code: 'pase_failed' });
    expect(classifyFailure(errorOf('NoResponseTimeoutError'), bluetooth({ step: 'connecting_ble' }))).toEqual({
      code: 'pase_failed',
    });
  });

  it('lets the device leave Bluetooth only once it may join the network', () => {
    expect(['connecting_ble', 'pase', 'attestation', null].map(carrierMayLeave)).toEqual([false, false, false, false]);
    expect(['network_setup', 'case', 'interrogating', 'completed'].map(carrierMayLeave)).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
