/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException } from '@nestjs/common';
import { MachineBusyError } from '../../../../resources/usage/errors/machine-busy.error';
import { OwnSessionAlreadyEndedError } from '../../../../resources/usage/errors/own-session-already-ended.error';
import { LifecycleInProgressError } from '../../../../resources/usage/errors/lifecycle-in-progress.error';
import { ProjectSwitchPendingError } from '../../../../resources/usage/errors/project-switch-pending.error';
import { SessionChangeInterruptedError } from '../../../../resources/usage/errors/session-change-interrupted.error';
import { NamedSessionNotActiveError } from '../../../../resources/usage/errors/named-session-not-active.error';
import { NoActiveSessionError } from '../../../../resources/usage/errors/no-active-session.error';
import { NoOwnActiveSessionError } from '../../../../resources/usage/errors/no-own-active-session.error';
import { NotAllowedToEndSessionError } from '../../../../resources/usage/errors/not-allowed-to-end-session.error';
import { AttractapEventType } from '../../websocket.types';
import { AttractapSessionHandler, READER_SWITCH_WAIT_MS } from './session.handler';

const user = { id: 1, username: 'u' };

/** The session handler around a start or stop that may wait for a shared machine. */
function setup() {
  const handler: any = Object.create(AttractapSessionHandler.prototype);
  const usage = {
    startSession: jest.fn(),
    endSession: jest.fn(),
    resolveStartRequest: jest.fn(async (_resourceId: number, request: object) => request),
  };
  const release = jest.fn();
  const cardSessions = { hold: jest.fn().mockReturnValue(release), resume: jest.fn().mockReturnValue(false) };
  const resourceListService = { sendResourceListToSocket: jest.fn().mockResolvedValue(undefined) };
  Object.assign(handler, {
    logger: { log: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
    usersService: { findOne: jest.fn().mockResolvedValue(user) },
    resourceUsageService: usage,
    resourceActionGuard: { validateResourceAction: jest.fn().mockResolvedValue(true) },
    resourceListService,
    formsHandler: { ensureFormsSatisfied: jest.fn().mockResolvedValue([]), clearFormDraft: jest.fn() },
    supervisionService: { settleByCard: jest.fn() },
    billingService: { getResourceUsageCharge: jest.fn().mockResolvedValue(null), getConfiguration: jest.fn() },
    sumUpService: { getIsEnabled: jest.fn().mockResolvedValue(false) },
    endMaintenanceRequests: { fileAfterEnd: jest.fn().mockResolvedValue(undefined) },
    startGate: { run: jest.fn().mockResolvedValue({ kind: 'proceed' }), afterStop: jest.fn() },
    cardSessions,
  });
  const socket: any = {
    id: 's',
    readerId: 5,
    state: { verifiedUserId: 1 },
    sendMessage: jest.fn().mockResolvedValue(undefined),
  };
  const lastReply = () => socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  return {
    handler: handler as AttractapSessionHandler,
    usage,
    cardSessions,
    release,
    resourceListService,
    socket,
    lastReply,
  };
}

const event = (type: AttractapEventType) => ({ type, payload: { resourceId: 10, requestId: 4 } }) as any;

describe('AttractapSessionHandler while a start or stop waits for a shared machine', () => {
  describe.each([
    ['start', 'startSession', 'handleStartResourceUsageSession', AttractapEventType.START_RESOURCE_USAGE_SESSION],
    ['stop', 'endSession', 'handleStopResourceUsageSession', AttractapEventType.STOP_RESOURCE_USAGE_SESSION],
  ] as const)('a %s', (_name, serviceMethod, handlerMethod, type) => {
    it.each([
      ['succeeds', () => Promise.resolve({ id: 99, userId: 1 })],
      ['waits too long', () => Promise.reject(new MachineBusyError())],
    ])('holds the card session while in flight and lets it go once when it %s', async (_outcome, outcome) => {
      const { handler, usage, cardSessions, release, socket } = setup();
      let heldMeanwhile = false;
      usage[serviceMethod].mockImplementationOnce(() => {
        heldMeanwhile = cardSessions.hold.mock.calls.length === 1 && release.mock.calls.length === 0;
        return outcome();
      });
      await (handler as any)[handlerMethod](socket, event(type));
      expect(heldMeanwhile).toBe(true);
      expect(cardSessions.hold).toHaveBeenCalledWith(socket);
      expect(release).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['MachineBusyError', () => new MachineBusyError()],
      ['SessionChangeInterruptedError', () => new SessionChangeInterruptedError()],
    ])('reports a retryable %s and refreshes the row', async (name, createError) => {
      const { handler, usage, resourceListService, socket, lastReply } = setup();
      usage[serviceMethod].mockRejectedValueOnce(createError());
      await (handler as any)[handlerMethod](socket, event(type));
      expect(lastReply()).toMatchObject({ error: name, requestId: 4 });
      expect(resourceListService.sendResourceListToSocket).toHaveBeenCalledWith(socket, {
        resourceIds: new Set([10]),
      });
    });
  });

  // ATT-1450: the reader names the card holder's own session of the tap.
  describe('a stop that names a session', () => {
    const stopEvent = (usageId?: number) =>
      ({
        type: AttractapEventType.STOP_RESOURCE_USAGE_SESSION,
        payload: { resourceId: 10, requestId: 4, ...(usageId === undefined ? {} : { usageId }) },
      }) as any;

    it('follows the own session for at most the reader wait', async () => {
      const { handler, usage, socket } = setup();
      usage.endSession.mockResolvedValueOnce({ id: 12, userId: 1 });
      await handler.handleStopResourceUsageSession(socket, stopEvent(9));
      expect(usage.endSession).toHaveBeenCalledWith(
        10,
        user,
        expect.objectContaining({ usageId: 9 }),
        expect.objectContaining({ followOwnSessionWithinMs: READER_SWITCH_WAIT_MS }),
      );
    });

    it('answers SESSION_ALREADY_ENDED when the own session is gone, and refreshes the row', async () => {
      const { handler, usage, resourceListService, socket, lastReply } = setup();
      usage.endSession.mockRejectedValueOnce(new OwnSessionAlreadyEndedError());
      await handler.handleStopResourceUsageSession(socket, stopEvent(9));
      expect(lastReply()).toMatchObject({ error: 'SESSION_ALREADY_ENDED', requestId: 4 });
      expect(resourceListService.sendResourceListToSocket).toHaveBeenCalledWith(socket, {
        resourceIds: new Set([10]),
      });
    });

    it.each([
      ['the own session is gone', () => new OwnSessionAlreadyEndedError()],
      ['a project switch is pending', () => new ProjectSwitchPendingError()],
    ])('files no maintenance request when %s', async (_case, createError) => {
      const { handler, usage, socket } = setup();
      usage.endSession.mockRejectedValueOnce(createError());
      const stop = stopEvent(9);
      stop.payload.maintenanceRequest = { reason: 'Kette lose' };
      await handler.handleStopResourceUsageSession(socket, stop);
      expect((handler as any).endMaintenanceRequests.fileAfterEnd).not.toHaveBeenCalled();
    });

    it.each([
      ['a pending project switch', () => new ProjectSwitchPendingError()],
      ['a start or stop that still holds the machine after the wait', () => new LifecycleInProgressError()],
    ])('reports %s as SESSION_CHANGE_IN_PROGRESS and refreshes the row', async (_case, createError) => {
      const { handler, usage, resourceListService, socket, lastReply } = setup();
      usage.endSession.mockRejectedValueOnce(createError());
      await handler.handleStopResourceUsageSession(socket, stopEvent(9));
      expect(lastReply()).toEqual({ error: 'SESSION_CHANGE_IN_PROGRESS', requestId: 4 });
      expect(resourceListService.sendResourceListToSocket).toHaveBeenCalledWith(socket, {
        resourceIds: new Set([10]),
      });
    });

    it.each([
      ["somebody else's named session", () => new NamedSessionNotActiveError()],
      ['no session at all', () => new NoActiveSessionError()],
    ])('answers SESSION_NOT_ACTIVE when %s is gone, and refreshes the row', async (_case, createError) => {
      const { handler, usage, resourceListService, socket, lastReply } = setup();
      usage.endSession.mockRejectedValueOnce(createError());
      await handler.handleStopResourceUsageSession(socket, stopEvent(5));
      expect(lastReply()).toEqual({ error: 'SESSION_NOT_ACTIVE', requestId: 4 });
      expect(resourceListService.sendResourceListToSocket).toHaveBeenCalledWith(socket, {
        resourceIds: new Set([10]),
      });
    });

    it.each([
      ['NOT_ALLOWED_TO_END_SESSION', 'the card holder may not end it', () => new NotAllowedToEndSessionError()],
      ['NoOwnActiveSessionError', 'the card holder has no own session', () => new NoOwnActiveSessionError()],
      ['STOP_FAILED', 'an unknown error', () => new Error('db down: relation "x" does not exist')],
      ['STOP_FAILED', 'an unknown HTTP refusal', () => new BadRequestException('Some English sentence')],
    ])('answers %s when %s, without the server message', async (code, _case, createError) => {
      const { handler, usage, resourceListService, socket, lastReply } = setup();
      usage.endSession.mockRejectedValueOnce(createError());
      await handler.handleStopResourceUsageSession(socket, stopEvent(5));
      expect(lastReply()).toEqual({ error: code, requestId: 4 });
      expect(resourceListService.sendResourceListToSocket).not.toHaveBeenCalled();
    });
  });
});
