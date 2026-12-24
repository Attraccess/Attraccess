import { DeviceNodeFailure } from '../../../devices/errors';
import { ExternalEffectFailureError } from './external-effect-failure.error';

describe('ExternalEffectFailureError', () => {
  it.each(['transport-dispatch', 'acknowledgement-timeout', 'controller-rejection', 'node-failure'] as const)(
    'exposes %s in the user-facing response',
    (failureKind) => {
      const error = new ExternalEffectFailureError('External controller failed', new Error('cause'), failureKind);

      expect(error.getStatus()).toBe(503);
      expect(error.getResponse()).toEqual({
        statusCode: 503,
        error: 'External effect failed',
        code: 'DEVICE_ACTION_FAILED',
        message: 'External controller failed',
        failureKind,
      });
    },
  );

  const responseTo = (result: Record<string, unknown>) =>
    new ExternalEffectFailureError(
      'failed',
      new DeviceNodeFailure('failed', 'controller-rejection', { lock: result }),
      'controller-rejection',
    ).getResponse() as Record<string, unknown>;

  it('names the device and the known reason in both languages', () => {
    expect(responseTo({ deviceId: 'd-1', deviceName: 'Front door', reason: 'lock_jammed' })).toMatchObject({
      deviceName: 'Front door',
      reason: { code: 'lock_jammed', en: 'The lock is jammed', de: 'Das Schloss klemmt' },
    });
  });

  it('leaves out an ID that stands in for the name, and a reason without a text', () => {
    const response = responseTo({ deviceId: 'd-1', deviceName: 'd-1', reason: 'warp_core_breach' });
    expect(response).not.toHaveProperty('deviceName');
    expect(response).not.toHaveProperty('reason');
  });
});
