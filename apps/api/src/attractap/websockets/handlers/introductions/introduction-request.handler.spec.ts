/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MessagingService } from '../../../../messaging/messaging.service';
import { MessageRateLimitExceededException } from '../../../../messaging/rate-limiting/message-rate-limit.exception';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapService } from '../../../attractap.service';
import { AttractapEventType } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';
import { CardSessionService } from '../ui/card-session.service';
import { AttractapIntroductionRequestHandler } from './introduction-request.handler';
import { ReaderIntroductionsService } from './reader-introductions.service';

describe('AttractapIntroductionRequestHandler', () => {
  let handler: AttractapIntroductionRequestHandler;
  let sendIntroductionRequest: jest.Mock;
  let canSee: jest.Mock;
  let permissions: Set<string>;
  let socket: any;

  beforeEach(async () => {
    sendIntroductionRequest = jest.fn().mockResolvedValue({ createdAt: new Date('2026-01-01T13:32:00Z') });
    canSee = jest.fn().mockResolvedValue(true);
    permissions = new Set(['resources.read']);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttractapIntroductionRequestHandler,
        ResourceActionGuard,
        { provide: ResourceUsageService, useValue: {} },
        CardSessionService,
        {
          provide: AttractapService,
          useValue: { findReaderById: jest.fn().mockResolvedValue({ resources: [{ id: 5 }] }) },
        },
        { provide: UsersService, useValue: { findOne: jest.fn().mockResolvedValue({ id: 7 }) } },
        { provide: MessagingService, useValue: { sendIntroductionRequest } },
        {
          provide: ReaderIntroductionsService,
          useValue: { requestedAt: (_reader: number, at: Date) => ({ requestedAt: at.toISOString() }) },
        },
        { provide: ResourceListVisibilityService, useValue: { canSee } },
        { provide: RbacService, useValue: { getEffectivePermissions: jest.fn(async () => permissions) } },
      ],
    }).compile();
    handler = moduleRef.get(AttractapIntroductionRequestHandler);
    socket = { readerId: 42, state: { verifiedUserId: 7 }, sendMessage: jest.fn().mockResolvedValue(undefined) };
  });

  const send = async (payload: Record<string, unknown>) => {
    await handler.handleRequestIntroduction(socket, { type: AttractapEventType.REQUEST_INTRODUCTION, payload } as any);
    return socket.sendMessage.mock.calls.map(([event]: any) => event.data.payload);
  };

  it('sends the message of the card holder and answers when', async () => {
    expect(await send({ resourceId: 5, message: ' Wann passt es? ', requestId: 3 })).toEqual([
      { success: true, requestedAt: '2026-01-01T13:32:00.000Z', resourceId: 5, requestId: 3 },
    ]);
    expect(sendIntroductionRequest).toHaveBeenCalledWith(5, 7, 'Wann passt es?');
  });

  it.each([['   '], [undefined], ['x'.repeat(10_001)]])('refuses a message the chat would refuse', async (message) => {
    expect(await send({ resourceId: 5, message })).toEqual([{ error: 'INVALID_MESSAGE', resourceId: 5 }]);
    expect(sendIntroductionRequest).not.toHaveBeenCalled();
  });

  it('answers for a machine the person may not see as if it did not exist', async () => {
    canSee.mockResolvedValue(false);
    expect(await send({ resourceId: 5, message: 'Hallo' })).toEqual([{ error: 'RESOURCE_NOT_FOUND', resourceId: 5 }]);
    canSee.mockResolvedValue(true);
    permissions = new Set();
    await send({ resourceId: 5, message: 'Hallo' });
    expect(sendIntroductionRequest).not.toHaveBeenCalled();
  });

  it.each([
    [new MessageRateLimitExceededException(40), 'RATE_LIMITED'],
    [new NotFoundException(), 'NO_INTRODUCER'],
    [new Error('database gone'), 'REQUEST_FAILED'],
  ])('names the reason when nothing was sent', async (error, code) => {
    sendIntroductionRequest.mockRejectedValue(error);
    expect(await send({ resourceId: 5, message: 'Hallo', requestId: 9 })).toEqual([
      { error: code, resourceId: 5, requestId: 9 },
    ]);
  });

  it('sends a message once when its attempt is repeated after a lost answer', async () => {
    const request = { resourceId: 5, message: 'Hallo', attempt: 3, cardSessionId: 'card' };
    await Promise.all([send({ ...request, requestId: 4 }), send({ ...request, requestId: 6 })]);
    expect(await send({ ...request, requestId: 7 })).toEqual(
      [4, 6, 7].map((requestId) => ({
        success: true,
        requestedAt: '2026-01-01T13:32:00.000Z',
        resourceId: 5,
        requestId,
      })),
    );
    expect(sendIntroductionRequest).toHaveBeenCalledTimes(1);

    // Another text, another request, and another person's.
    await send({ ...request, message: 'Guten Tag' });
    await send({ ...request, attempt: 8 });
    await send({ ...request, attempt: 8, cardSessionId: 'next' });
    expect(sendIntroductionRequest).toHaveBeenCalledTimes(4);
  });

  it('tries a repeated attempt anew when nothing was sent', async () => {
    sendIntroductionRequest.mockRejectedValueOnce(new Error('database gone'));
    const request = { resourceId: 5, message: 'Hallo', attempt: 3 };
    await send(request);
    const [first, second] = await send(request);
    expect(first).toMatchObject({ error: 'REQUEST_FAILED' });
    expect(second).toMatchObject({ success: true });
  });

  it('needs somebody signed in', async () => {
    socket.state.verifiedUserId = null;
    expect(await send({ resourceId: 5, message: 'Hallo' })).toEqual([{ error: 'USER_NOT_AUTHENTICATED' }]);
  });
});
