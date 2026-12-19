import { securityHarness } from './harness.test-utils';
import {
  controllerSupport,
  CONTROLLER_IDENTITY_UNREADABLE,
  FIRMWARE_BASELINE_UNSUPPORTED,
  firmwareMismatchMessage,
} from './controller-support';
import type { DeliveryAttempt } from './delivery/delivery-attempt';
import { HOST_KEY_REPLACEMENT_MISMATCH } from './delivery/host-key-replacement';
import { IDENTITY_REFUSAL_NEXT_STEP, isIdentityRefusal } from './identity-refusal';

const refusals = [
  ['an older firmware', firmwareMismatchMessage('751-9403', '04.06.03(28)')],
  ['a firmware 31 with a foreign system release', firmwareMismatchMessage('751-9301', '04.09.01(31)')],
  ['a firmware 32 with a foreign system release', firmwareMismatchMessage('751-9402', '04.10.06(32)')],
  ['the server firmware baseline', FIRMWARE_BASELINE_UNSUPPORTED],
  [
    'an unrecognised model',
    "Controller model could not be recognised (model 'CC100-751-9999', compatible 'wago,x'). Attraccess commissions WAGO CC100 751-9301, 751-9401, 751-9402 and 751-9403 only.",
  ],
  [
    'a model the bundled runtime lacks',
    'The bundled CC100 runtime does not support the 751-9403. Update Attraccess to a release whose runtime supports this model.',
  ],
] as const;

describe('delivery retry after an identity refusal', () => {
  const fail = async (safeFailure: string) => {
    const harness = await securityHarness();
    const attempt = { credentialsTouched: false, safeFailure } as DeliveryAttempt;
    return harness.service['failDelivery'](harness.session, new Error(safeFailure), attempt);
  };

  it.each(refusals)('offers no retry for %s', async (_name, message) => {
    expect(isIdentityRefusal(message)).toBe(true);
    const result = await fail(message);
    expect(result).toMatchObject({
      state: 'delivery_failed',
      failureReason: message,
      progressDetail: IDENTITY_REFUSAL_NEXT_STEP,
      deliveryRetryable: false,
    });
  });

  it('keeps the retry for an identity that could not be read', async () => {
    expect(controllerSupport('', '31')).toMatchObject({
      reason: 'unreadable',
      message: CONTROLLER_IDENTITY_UNREADABLE,
    });
    const message = CONTROLLER_IDENTITY_UNREADABLE;
    expect(isIdentityRefusal(message)).toBe(false);
    const result = await fail(message);
    expect(result.deliveryRetryable).toBe(true);
    expect(result.progressDetail).toContain('Clean up any interrupted preparation');
  });

  it('keeps the retry for a foreign key after the factory-key replacement, and its text asks for one', async () => {
    // The session stays pinned to the key Attraccess created: a retry reaches the controller once the address
    // conflict is fixed, and fails as a changed host key while the other device still answers.
    expect(isIdentityRefusal(HOST_KEY_REPLACEMENT_MISMATCH)).toBe(false);
    expect(HOST_KEY_REPLACEMENT_MISMATCH).toMatch(/then retry installation\.$/);
    const result = await fail(HOST_KEY_REPLACEMENT_MISMATCH);
    expect(result.deliveryRetryable).toBe(true);
  });

  it('keeps the retry for other delivery failures', async () => {
    const result = await fail('Delivery did not finish.');
    expect(result.deliveryRetryable).toBe(true);
    expect(isIdentityRefusal(null)).toBe(false);
  });
});
