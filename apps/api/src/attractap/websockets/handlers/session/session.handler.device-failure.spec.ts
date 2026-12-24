/* eslint-disable @typescript-eslint/no-explicit-any */
// ATT-1760: what a reader hears when a device keeps a session from starting or ending.
import { ExternalEffectFailureError } from '../../../../resources/flows/errors/external-effect-failure.error';
import { NotAllowedToForceEndError } from '../../../../resources/usage/errors/not-allowed-to-force-end.error';
import { SessionEndFailedError } from '../../../../resources/usage/errors/session-end-failed.error';
import { DeviceNodeFailure } from '../../../../devices/errors';
import { AttractapEventType } from '../../websocket.types';
import { AttractapSessionHandler } from './session.handler';

const user = { id: 1, username: 'u' };

function setup(sessionEndFailure: boolean) {
  const usage = {
    startSession: jest.fn(),
    endSession: jest.fn(),
    resolveStartRequest: jest.fn(async (_resourceId: number, request: object) => request),
  };
  const handler: any = Object.assign(Object.create(AttractapSessionHandler.prototype), {
    logger: { log: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
    usersService: { findOne: jest.fn().mockResolvedValue(user) },
    resourceUsageService: usage,
    resourceActionGuard: { validateResourceAction: jest.fn().mockResolvedValue(true) },
    resourceListService: { sendResourceListToSocket: jest.fn().mockResolvedValue(undefined) },
    formsHandler: { ensureFormsSatisfied: jest.fn().mockResolvedValue([]), clearFormDraft: jest.fn() },
    supervisionService: { settleByCard: jest.fn() },
    billingService: { getResourceUsageCharge: jest.fn().mockResolvedValue(null), getConfiguration: jest.fn() },
    sumUpService: { getIsEnabled: jest.fn().mockResolvedValue(false) },
    endMaintenanceRequests: { fileAfterEnd: jest.fn().mockResolvedValue(undefined) },
    startGate: { run: jest.fn().mockResolvedValue({ kind: 'proceed' }), afterStop: jest.fn() },
    cardSessions: { hold: jest.fn().mockReturnValue(jest.fn()), resume: jest.fn().mockReturnValue(false) },
  });
  const socket: any = {
    id: 's',
    readerId: 5,
    state: { verifiedUserId: 1, sessionEndFailure },
    sendMessage: jest.fn().mockResolvedValue(undefined),
  };
  const stop = async (payload = {}) => {
    await handler.handleStopResourceUsageSession(socket, {
      type: AttractapEventType.STOP_RESOURCE_USAGE_SESSION,
      payload: { resourceId: 10, requestId: 4, usageId: 9, ...payload },
    });
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  };
  const start = async () => {
    await handler.handleStartResourceUsageSession(socket, {
      type: AttractapEventType.START_RESOURCE_USAGE_SESSION,
      payload: { resourceId: 10, requestId: 4 },
    });
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  };
  return { handler, usage, stop, start };
}

const refused = () =>
  new ExternalEffectFailureError(
    'raw english sentence',
    new DeviceNodeFailure('raw', 'controller-rejection', {
      result: { deviceId: 'd1', deviceName: 'Relay', reason: 'made_up_code' },
    }),
    'controller-rejection',
  );
const failedEnd = () => new SessionEndFailedError(refused(), { usageId: 12, canForceEnd: true });

describe('AttractapSessionHandler when a device does not do its part', () => {
  it('names the failure and what may be done on a reader that has the screen for it', async () => {
    const { usage, stop } = setup(true);
    usage.endSession.mockRejectedValueOnce(failedEnd());
    expect(await stop()).toEqual({
      error: 'SESSION_END_DEVICE_FAILED',
      requestId: 4,
      // The unknown reason code stays out.
      failure: { kind: 'refused', deviceName: 'Relay', usageId: 12, canForceEnd: true, canContactManager: true },
    });
  });

  it('answers older firmware with the code it knows', async () => {
    const { usage, stop } = setup(false);
    usage.endSession.mockRejectedValueOnce(failedEnd());
    expect(await stop()).toEqual({ error: 'STOP_FAILED', requestId: 4 });
  });

  it('passes a forced end on, and only a real one', async () => {
    const { usage, stop } = setup(true);
    usage.endSession.mockResolvedValue({ id: 9, userId: 1, endedDespite: 'forced' });
    expect(await stop({ force: true })).toMatchObject({ success: true, endedDespite: 'forced' });
    expect(usage.endSession.mock.calls[0][2]).toMatchObject({ usageId: 9, force: true });
    await stop({ force: 'yes' });
    expect(usage.endSession.mock.calls[1][2]).not.toHaveProperty('force');
  });

  it('refuses the forced end of somebody who does not manage the machine by code', async () => {
    const { usage, stop } = setup(true);
    usage.endSession.mockRejectedValueOnce(new NotAllowedToForceEndError());
    expect(await stop({ force: true })).toEqual({ error: 'NOT_ALLOWED_TO_FORCE_END', requestId: 4 });
  });

  it('says by code that a start failed because of a device, never with the raw sentence', async () => {
    const { usage, start } = setup(true);
    usage.startSession.mockRejectedValueOnce(refused());
    expect(await start()).toEqual({
      error: 'START_DEVICE_FAILED',
      requestId: 4,
      failure: { kind: 'refused', deviceName: 'Relay' },
    });
  });
});
