/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { Test } from '@nestjs/testing';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapService } from '../../../attractap.service';
import { CardOperationsService } from '../../card-operations.service';
import { AttractapEventType } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';
import { CardSessionService } from '../ui/card-session.service';
import { AttractapIntroductionGrantHandler, GRANT_TTL_MS } from './introduction-grant.handler';
import { ReaderIntroductionsService } from './reader-introductions.service';

describe('AttractapIntroductionGrantHandler', () => {
  const INTRODUCER = 7;
  const TRAINEE = 8;
  let handler: AttractapIntroductionGrantHandler;
  let cards: { verifyCard: jest.Mock; recheckCard: jest.Mock };
  let introductions: Record<'mayIntroduce' | 'isGroupOfResource' | 'isIntroduced' | 'grant', jest.Mock>;
  let socket: any;

  beforeEach(async () => {
    cards = {
      verifyCard: jest.fn().mockResolvedValue({
        ok: true,
        card: { user: { id: TRAINEE, username: 'alex', firstName: 'Alex', lastName: 'Novak' } },
      }),
      recheckCard: jest.fn().mockResolvedValue({ ok: true }),
    };
    introductions = {
      // Only the introducer has the right, never the person whose card was tapped.
      mayIntroduce: jest.fn(async (user: { id: number }) => user.id === INTRODUCER),
      isGroupOfResource: jest.fn().mockResolvedValue(true),
      isIntroduced: jest.fn().mockResolvedValue(false),
      grant: jest.fn().mockResolvedValue(undefined),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttractapIntroductionGrantHandler,
        ResourceActionGuard,
        { provide: ResourceUsageService, useValue: {} },
        CardSessionService,
        {
          provide: AttractapService,
          useValue: { findReaderById: jest.fn().mockResolvedValue({ resources: [{ id: 5 }, { id: 6 }] }) },
        },
        { provide: UsersService, useValue: { findOne: jest.fn().mockResolvedValue({ id: INTRODUCER }) } },
        { provide: CardOperationsService, useValue: cards },
        { provide: ReaderIntroductionsService, useValue: introductions },
        { provide: RbacService, useValue: { getEffectivePermissions: jest.fn().mockResolvedValue(new Set()) } },
      ],
    }).compile();
    handler = moduleRef.get(AttractapIntroductionGrantHandler);
    socket = { readerId: 42, state: { verifiedUserId: INTRODUCER }, sendMessage: jest.fn().mockResolvedValue(true) };
  });

  afterEach(() => jest.useRealTimers());

  const last = () => socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  const tap = async () => {
    await handler.handleCardDetected(socket, { uid: '04AA', detectionId: 1 }, 5, undefined);
    return last();
  };
  const confirm = async (payload: Record<string, unknown>) => {
    await handler.handleConfirm(socket, {
      type: AttractapEventType.CONFIRM_INTRODUCTION_GRANT,
      payload: { resourceId: 5, ...payload },
    } as any);
    return last();
  };

  it('names the other person, keeps the introducer signed in and saves nothing yet', async () => {
    expect(await tap()).toEqual({
      grantId: expect.any(String),
      displayName: 'Alex Novak',
      resourceId: 5,
      detectionId: 1,
    });
    expect(socket.state.verifiedUserId).toBe(INTRODUCER);
    expect(introductions.grant).not.toHaveBeenCalled();
  });

  it('introduces on behalf of the introducer once confirmed', async () => {
    const { grantId } = await tap();
    expect(await confirm({ grantId, requestId: 4 })).toEqual({
      success: true,
      alreadyIntroduced: false,
      resourceId: 5,
      requestId: 4,
    });
    expect(introductions.grant).toHaveBeenCalledWith(INTRODUCER, TRAINEE, { resourceId: 5, groupId: undefined });
  });

  it('grants once however often the confirmation arrives', async () => {
    const { grantId } = await tap();
    await Promise.all([confirm({ grantId }), confirm({ grantId })]);
    // The first answer got lost: the same question gets the same answer, not "already introduced".
    introductions.isIntroduced.mockResolvedValue(true);
    expect(await confirm({ grantId })).toMatchObject({ success: true, alreadyIntroduced: false });
    expect(introductions.grant).toHaveBeenCalledTimes(1);
  });

  it('tries again after a failure', async () => {
    const { grantId } = await tap();
    introductions.grant.mockRejectedValueOnce(new Error('database gone'));
    expect(await confirm({ grantId })).toMatchObject({ error: 'REQUEST_FAILED' });
    expect(await confirm({ grantId })).toMatchObject({ success: true });
  });

  it('changes nothing for somebody who is already introduced', async () => {
    introductions.isIntroduced.mockResolvedValue(true);
    const { grantId } = await tap();
    expect(await confirm({ grantId })).toMatchObject({ success: true, alreadyIntroduced: true });
    expect(introductions.grant).not.toHaveBeenCalled();
  });

  it('checks the right again for the confirmed target', async () => {
    const { grantId } = await tap();
    introductions.mayIntroduce.mockImplementation(async (_user, { groupId }) => groupId === undefined);
    expect(await confirm({ grantId, groupId: 3 })).toMatchObject({ error: 'NOT_AUTHORIZED' });
    introductions.mayIntroduce.mockResolvedValue(true);
    introductions.isGroupOfResource.mockResolvedValue(false);
    expect(await confirm({ grantId, groupId: 3 })).toMatchObject({ error: 'NOT_AUTHORIZED' });
    expect(introductions.grant).not.toHaveBeenCalled();
  });

  it('checks the card again', async () => {
    const { grantId } = await tap();
    cards.recheckCard.mockResolvedValue({ ok: false, error: 'CARD_NOT_ACTIVE' });
    expect(await confirm({ grantId })).toMatchObject({ error: 'CARD_NOT_ACTIVE' });
    expect(cards.recheckCard).toHaveBeenCalledWith('04AA', TRAINEE);
    expect(introductions.grant).not.toHaveBeenCalled();
  });

  it('accepts only the grant it opened, for its machine, its introducer and a limited time', async () => {
    expect(await confirm({ grantId: 'made-up' })).toMatchObject({ error: 'GRANT_EXPIRED' });
    const { grantId } = await tap();
    expect(await confirm({ grantId: 'made-up' })).toMatchObject({ error: 'GRANT_EXPIRED' });
    expect(await confirm({ grantId, resourceId: 6 })).toMatchObject({ error: 'GRANT_EXPIRED' });
    socket.state.verifiedUserId = TRAINEE;
    expect(await confirm({ grantId })).toMatchObject({ error: 'GRANT_EXPIRED' });
    socket.state.verifiedUserId = INTRODUCER;
    jest.useFakeTimers({ now: Date.now() + GRANT_TTL_MS + 1, doNotFake: ['nextTick', 'setImmediate'] });
    expect(await confirm({ grantId })).toMatchObject({ error: 'GRANT_EXPIRED' });
    expect(introductions.grant).not.toHaveBeenCalled();
  });

  it('refuses the own card and passes on why a card was refused', async () => {
    cards.verifyCard.mockResolvedValueOnce({ ok: true, card: { user: { id: INTRODUCER, username: 'jana' } } });
    expect(await tap()).toMatchObject({ error: 'OWN_CARD' });
    cards.verifyCard.mockResolvedValueOnce({ ok: false, error: 'UID_ONLY_CARDS_DISABLED' });
    expect(await tap()).toMatchObject({ error: 'UID_ONLY_CARDS_DISABLED' });
    expect(socket.state.introductionGrant).toBeNull();
  });

  it('does not even check a card for somebody without the right', async () => {
    introductions.mayIntroduce.mockResolvedValue(false);
    expect(await tap()).toMatchObject({ error: 'NOT_AUTHORIZED' });
    expect(cards.verifyCard).not.toHaveBeenCalled();
  });

  it('opens nothing when the introducer signed out while the card was checked', async () => {
    cards.verifyCard.mockImplementation(async () => {
      socket.state.verifiedUserId = null;
      return { ok: true, card: { user: { id: TRAINEE, username: 'alex' } } };
    });
    await handler.handleCardDetected(socket, { uid: '04AA', detectionId: 1 }, 5, undefined);
    expect(socket.sendMessage).not.toHaveBeenCalled();
    expect(socket.state.introductionGrant).toBeNull();
  });

  it('answers a refusal before the card check so that the reader recognizes it', async () => {
    const { findReaderById } = handler['resourceActionGuard']['attractapService'] as unknown as Record<
      string,
      jest.Mock
    >;
    findReaderById.mockResolvedValue({ resources: [] });
    expect(await tap()).toEqual({ error: 'RESOURCE_NOT_ASSOCIATED_WITH_READER', resourceId: 5, detectionId: 1 });
  });
});
