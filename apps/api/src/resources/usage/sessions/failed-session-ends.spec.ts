import { FailedSessionEndAction, ResourceType, type UsageSession } from '@attraccess/application-models';
import { DeviceNodeFailure } from '../../../devices/errors';
import { ExternalEffectFailureError } from '../../flows/errors/external-effect-failure.error';
import { FailedSessionEndRuleController } from './failed-session-end-rule.controller';
import { FailedSessionEnds } from './failed-session-ends';

const ipad = { id: 1, name: 'Laser iPad' };
const session = { id: 4, resourceId: 3, resource: { type: ResourceType.Machine } } as UsageSession;

function build(ipads: (typeof ipad)[]) {
  const ipadLocks = { find: jest.fn().mockResolvedValue(ipads) };
  const ends = new FailedSessionEnds(
    { countFailedEnds: async () => 5, recordFailedEnd: jest.fn() } as never,
    { verifyLicense: async () => undefined } as never,
    {} as never,
    {} as never,
    ipadLocks as never,
  );
  return { ends, ipadLocks };
}

const failure = (reason: string) =>
  new ExternalEffectFailureError(
    'failed',
    new DeviceNodeFailure('failed', 'transport-dispatch', { lock: { deviceId: '1', reason } }),
    'transport-dispatch',
  );

describe('FailedSessionEnds', () => {
  it.each([
    ['another device of the machine fails', [ipad], 'not_connected'],
    ['an iPad fails that no flow of the machine locks any more', [], 'ipad_app_not_open'],
  ])('keeps the session running, however often it was tried, when %s', async (_when, ipads, reason) => {
    expect(await build(ipads).ends.planEnd(session, false, failure(reason))).toBeNull();
  });

  it('does what the machine is set to without an iPad', async () => {
    const { ends } = build([]);
    expect(await ends.planEnd(session, false, failure('not_connected'))).toBe(
      FailedSessionEndAction.REQUEST_MAINTENANCE,
    );
  });

  it('ends it by force also with an iPad', async () => {
    expect(await build([ipad]).ends.planEnd(session, true, failure('ipad_app_not_open'))).toBe('forced');
  });

  it('tells the settings of the machine which iPads decide', async () => {
    const { ipadLocks } = build([ipad]);
    const controller = new FailedSessionEndRuleController(ipadLocks as never);
    expect(await controller.getRule(3)).toEqual({ ipads: [ipad] });
    expect(ipadLocks.find).toHaveBeenCalledWith(3);
  });
});
