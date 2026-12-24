/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { Test } from '@nestjs/testing';
import { MachineHelpService } from '../../../../messaging/machine-help/machine-help.service';
import { NoMachineManagerError } from '../../../../messaging/machine-help/no-machine-manager.error';
import { MessageRateLimitExceededException } from '../../../../messaging/rate-limiting/message-rate-limit.exception';
import { NamedSessionNotActiveError } from '../../../../resources/usage/errors/named-session-not-active.error';
import { NotAllowedToEndSessionError } from '../../../../resources/usage/errors/not-allowed-to-end-session.error';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapEventType } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import { AttractapMachineHelpHandler } from './machine-help.handler';

describe('AttractapMachineHelpHandler', () => {
  let handler: AttractapMachineHelpHandler;
  let askToEndSession: jest.Mock;
  let validateResourceAction: jest.Mock;
  let socket: any;

  beforeEach(async () => {
    askToEndSession = jest.fn().mockResolvedValue({ id: 1 });
    validateResourceAction = jest.fn().mockResolvedValue(true);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttractapMachineHelpHandler,
        { provide: ResourceActionGuard, useValue: { validateResourceAction } },
        { provide: MachineHelpService, useValue: { askToEndSession } },
        { provide: UsersService, useValue: { findOne: jest.fn().mockResolvedValue({ id: 7 }) } },
        { provide: CardSessionService, useValue: { resume: jest.fn() } },
      ],
    }).compile();
    handler = moduleRef.get(AttractapMachineHelpHandler);
    socket = { readerId: 42, state: { verifiedUserId: 7 }, sendMessage: jest.fn().mockResolvedValue(undefined) };
  });

  const send = async (payload: Record<string, unknown> = {}) => {
    await handler.handleContactManager(socket, {
      type: AttractapEventType.CONTACT_MACHINE_MANAGER,
      payload: { resourceId: 5, usageId: 9, requestId: 3, cardSessionId: 'card', ...payload },
    } as any);
    return socket.sendMessage.mock.calls.map(([event]: any) => event.data.payload);
  };

  it('asks the managers in the name of the card holder', async () => {
    expect(await send()).toEqual([{ success: true, resourceId: 5, requestId: 3 }]);
    expect(askToEndSession).toHaveBeenCalledWith(5, { id: 7 }, 9);
  });

  it('sends one message when the request is repeated after a lost answer', async () => {
    await send();
    expect(await send({ requestId: 4 })).toEqual([
      { success: true, resourceId: 5, requestId: 3 },
      { success: true, resourceId: 5, requestId: 4 },
    ]);
    expect(askToEndSession).toHaveBeenCalledTimes(1);
  });

  it('may be sent again after it failed', async () => {
    askToEndSession.mockRejectedValueOnce(new Error('database gone'));
    await send();
    expect((await send()).at(-1)).toMatchObject({ success: true });
    expect(askToEndSession).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new NoMachineManagerError(), 'NO_MANAGER'],
    [new MessageRateLimitExceededException(40), 'RATE_LIMITED'],
    [new NamedSessionNotActiveError(), 'SESSION_NOT_ACTIVE'],
    [new NotAllowedToEndSessionError(), 'NOT_ALLOWED_TO_END_SESSION'],
    [new Error('database gone'), 'CONTACT_FAILED'],
  ])('names the reason when nothing was sent', async (error, code) => {
    askToEndSession.mockRejectedValue(error);
    expect(await send()).toEqual([{ error: code, resourceId: 5, requestId: 3 }]);
  });

  it('sends nothing for a machine the reader may not act on', async () => {
    validateResourceAction.mockResolvedValue(false);
    expect(await send()).toEqual([]);
    expect(askToEndSession).not.toHaveBeenCalled();
  });
});
