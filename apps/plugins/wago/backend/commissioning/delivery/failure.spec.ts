import { WagoManagedProvisioningError } from '../../runtime/managed/provisioning/provisioning-error';
import { securityHarness } from '../harness.test-utils';
import { WagoControllerLockError, WagoStorageCapacityError } from '../model';
import type { DeliveryAttempt } from './delivery-attempt';

const generic = 'Delivery did not finish.';

describe('a failed delivery', () => {
  const fail = async (error: Error, credentialsTouched: boolean, overrides = {}) => {
    const harness = await securityHarness(overrides);
    const attempt = { credentialsTouched, safeFailure: generic } as DeliveryAttempt;
    const result = await harness.service['failDelivery'](harness.session, error, attempt);
    return { ...harness, result };
  };

  it.each([
    ['full storage', new WagoStorageCapacityError(), 'Free space on the CC100'],
    ['a busy controller', new WagoControllerLockError(), 'The CC100 was busy'],
  ])('keeps the actionable reason for %s', async (_name, error, detail) => {
    const { result } = await fail(error, false);
    expect(result).toMatchObject({ state: 'delivery_failed', failureReason: error.message });
    expect(result.progressDetail).toContain(detail);
  });

  it('says that nothing was prepared when managed SSH prerequisites are missing', async () => {
    const error = new WagoManagedProvisioningError('filesystem');
    const { result } = await fail(error, false, { deliveryToken: null, dockerProvisionToken: null });
    expect(result.failureReason).toBe(error.message);
    expect(result.progressDetail).toContain('No controller preparation started');
  });

  it('never exposes an unknown error and asks for a cleanup', async () => {
    const { result, wago } = await fail(new Error('private-remote-output'), false, { enrollmentId: 7 });
    expect(result.failureReason).toBe(generic);
    expect(JSON.stringify(result)).not.toContain('private-remote-output');
    expect(result.progressDetail).toContain('Clean up any interrupted preparation');
    // Credentials the attempt never touched stay as they are.
    expect(wago.revokeEnrollmentById).not.toHaveBeenCalled();
  });

  it('revokes an enrolment the attempt touched', async () => {
    const { result, wago } = await fail(new Error('interrupted'), true, { enrollmentId: 7 });
    expect(wago.revokeEnrollmentById).toHaveBeenCalledWith(7, undefined);
    expect(result.state).toBe('delivery_failed');
  });

  it('flags an enrolment that could not be revoked', async () => {
    const harness = await securityHarness({ enrollmentId: 7 });
    harness.wago.revokeEnrollmentById.mockRejectedValue(new Error('broker unavailable'));
    const result = await harness.service['failDelivery'](harness.session, new Error('interrupted'), {
      credentialsTouched: true,
      safeFailure: generic,
    } as DeliveryAttempt);
    expect(result).toMatchObject({
      state: 'delivery_failed',
      failureReason: 'Delivery failed; bootstrap credential revocation requires attention.',
    });
  });
});
