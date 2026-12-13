/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MassIntroductionService } from '../../../../resources/mass-introductions/mass-introduction.service';
import { SettingsService } from '../../../../settings/settings.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapService } from '../../../attractap.service';
import { AttractapEventType } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';
import { CardSessionService } from '../ui/card-session.service';
import { AttractapMassIntroductionStartHandler } from './mass-introduction-start.handler';
import { ReaderIntroductionsService } from './reader-introductions.service';

describe('AttractapMassIntroductionStartHandler', () => {
  let handler: AttractapMassIntroductionStartHandler;
  let start: jest.Mock;
  let isGroupOfResource: jest.Mock;
  let getUrl: jest.Mock;
  let socket: any;
  const permissions = new Set(['resources.read']);

  beforeEach(async () => {
    start = jest.fn().mockResolvedValue({});
    isGroupOfResource = jest.fn().mockResolvedValue(true);
    getUrl = jest.fn().mockResolvedValue('https://example.test/');
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttractapMassIntroductionStartHandler,
        ResourceActionGuard,
        { provide: ResourceUsageService, useValue: {} },
        CardSessionService,
        {
          provide: AttractapService,
          useValue: { findReaderById: jest.fn().mockResolvedValue({ resources: [{ id: 5 }] }) },
        },
        { provide: UsersService, useValue: { findOne: jest.fn().mockResolvedValue({ id: 7, username: 'jana' }) } },
        { provide: MassIntroductionService, useValue: { start } },
        { provide: ReaderIntroductionsService, useValue: { isGroupOfResource } },
        { provide: SettingsService, useValue: { getUrl } },
        { provide: RbacService, useValue: { getEffectivePermissions: jest.fn().mockResolvedValue(permissions) } },
      ],
    }).compile();
    handler = moduleRef.get(AttractapMassIntroductionStartHandler);
    socket = { readerId: 42, state: { verifiedUserId: 7 }, sendMessage: jest.fn().mockResolvedValue(true) };
  });

  const send = async (payload: Record<string, unknown>) => {
    await handler.handleStart(socket, { type: AttractapEventType.START_MASS_INTRODUCTION, payload } as any);
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  };

  it('starts on this reader for the signed-in introducer', async () => {
    expect(await send({ resourceId: 5, requestId: 2 })).toEqual({ success: true, resourceId: 5, requestId: 2 });
    expect(start).toHaveBeenCalledWith(
      { id: 7, username: 'jana', effectivePermissions: permissions, authenticationMethod: 'session' },
      { resourceId: 5, readerId: 42 },
      { appUrl: 'https://example.test', requestId: 2 },
    );
  });

  it('starts for a group of the machine only, and without a public address for cards only', async () => {
    getUrl.mockResolvedValue(null);
    await send({ resourceId: 5, groupId: 3 });
    expect(start).toHaveBeenCalledWith(
      expect.anything(),
      { resourceGroupId: 3, readerId: 42 },
      { appUrl: null, requestId: undefined },
    );
    isGroupOfResource.mockResolvedValue(false);
    expect(await send({ resourceId: 5, groupId: 4 })).toMatchObject({ error: 'NOT_AUTHORIZED' });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ForbiddenException(), 'NOT_AUTHORIZED'],
    [new ConflictException(), 'READER_BUSY'],
    [new BadRequestException(), 'REQUEST_FAILED'],
  ])('names the reason when it did not start', async (error, code) => {
    start.mockRejectedValue(error);
    expect(await send({ resourceId: 5 })).toEqual({ error: code, resourceId: 5 });
  });
});
