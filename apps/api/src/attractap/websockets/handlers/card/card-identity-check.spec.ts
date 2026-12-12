/* eslint-disable @typescript-eslint/no-explicit-any */
import { ConflictException } from '@nestjs/common';
import { AttractapEventType } from '../../websocket.types';
import { createAttractapCardHandlerFixture } from './fixtures/handler.test-fixture';
import { resetTestFixture } from './fixtures/setup.test-fixture';

/**
 * ATT-1471: a login tap is also the card check an administrator may be waiting for, and an armed card check keeps
 * the reader from enrolling or resetting cards.
 */
describe('AttractapCardHandler identity checks', () => {
  const scope = createAttractapCardHandlerFixture();
  const handler = () => scope.handler as any;
  const identityChecks = () => handler().identityChecks as { recordVerifiedTap: jest.Mock; hasArmed: jest.Mock };
  const TAP = { uid: '04aabbcc', detectionId: 1 };
  const RESOURCE_ID = 10;
  const card = {
    id: 9,
    uid: '04aabbcc',
    type: 'aes',
    keyNo: 3,
    key: 'cardkey',
    isActive: true,
    user: { id: 5, username: 'carduser', firstName: 'Grace', lastName: 'Hopper' },
  };

  beforeEach(() => {
    resetTestFixture(scope);
  });

  const connected = () => {
    const socket = scope.createMockSocket();
    scope.websocketService.sockets.set(socket.id, socket);
    return socket;
  };
  const replies = (socket: any) =>
    socket.sendMessage.mock.calls
      .map(([event]: any[]) => event.data)
      .filter((data: any) => data.type === AttractapEventType.CARD_AUTHENTICATION_DATA)
      .map((data: any) => data.payload);
  const tap = (socket: any) => scope.handler.handleCardTap(socket, TAP, RESOURCE_ID);

  describe('login tap', () => {
    it('reports a verified tap to the identity checks and still logs the user in', async () => {
      const socket = connected();
      scope.attractapService.getNFCCardByUID.mockResolvedValue(card);

      await tap(socket);

      expect(identityChecks().recordVerifiedTap).toHaveBeenCalledTimes(1);
      expect(identityChecks().recordVerifiedTap).toHaveBeenCalledWith(42, card);
      expect(socket.state.verifiedUserId).toBe(5);
      expect(replies(socket)).toEqual([
        expect.objectContaining({
          username: 'carduser',
          displayName: 'Grace Hopper',
          cardSessionId: expect.any(String),
        }),
      ]);
    });

    it.each([
      ['an unknown card', null, 'CARD_NOT_FOUND'],
      ['an inactive card', { ...card, isActive: false }, 'CARD_NOT_ACTIVE'],
    ])('does not report %s', async (_name, stored, error) => {
      const socket = connected();
      scope.attractapService.getNFCCardByUID.mockResolvedValue(stored);

      await tap(socket);

      expect(identityChecks().recordVerifiedTap).not.toHaveBeenCalled();
      expect(replies(socket)).toEqual([{ error }]);
    });

    it('does not report a card the server could not authenticate', async () => {
      const socket = connected();
      scope.attractapService.getNFCCardByUID.mockResolvedValue(card);
      handler().cardOperations.verifyCard.mockResolvedValueOnce({ ok: false, error: 'CARD_AUTHENTICATION_FAILED' });

      await tap(socket);

      expect(identityChecks().recordVerifiedTap).not.toHaveBeenCalled();
      expect(socket.state.verifiedUserId).toBeNull();
      expect(replies(socket)).toEqual([{ error: 'CARD_AUTHENTICATION_FAILED' }]);
    });

    it('does not wait for the identity check to be recorded', async () => {
      const socket = connected();
      scope.attractapService.getNFCCardByUID.mockResolvedValue(card);
      identityChecks().recordVerifiedTap.mockReturnValue(new Promise(() => undefined));

      await tap(socket);

      expect(identityChecks().recordVerifiedTap).toHaveBeenCalledWith(42, card);
      expect(socket.state.verifiedUserId).toBe(5);
      expect(replies(socket)).toEqual([expect.objectContaining({ username: 'carduser' })]);
    });

    it('logs the user in when recording the identity check fails, leaving no unhandled rejection', async () => {
      const socket = connected();
      scope.attractapService.getNFCCardByUID.mockResolvedValue(card);
      identityChecks().recordVerifiedTap.mockRejectedValue(new Error('database down'));

      await tap(socket);
      // An unhandled rejection of the fire-and-forget call would surface here and fail the test (and crash the API).
      await new Promise(setImmediate);

      expect(socket.state.verifiedUserId).toBe(5);
      expect(replies(socket)).toEqual([expect.objectContaining({ username: 'carduser' })]);
    });
  });

  describe.each([
    ['enrollment', () => scope.handler.startEnrollOfNewNfcCard({ readerId: 42, userId: 1 }), 'enrollment'],
    ['reset', () => scope.handler.startResetOfNfcCard({ readerId: 42, userId: 1, cardId: 7 }), 'resetNfcCardData'],
  ] as const)('%s while a card check is armed', (_name, start, state) => {
    it('answers READER_BUSY and arms nothing', async () => {
      const socket = connected();
      identityChecks().hasArmed.mockResolvedValue(true);

      await expect(start()).rejects.toThrow(new ConflictException('READER_BUSY'));

      expect(identityChecks().hasArmed).toHaveBeenCalledWith(42);
      expect(socket.state[state]).toBeNull();
      expect(socket.sendMessage).not.toHaveBeenCalled();
    });

    it('arms once no card check is armed, the refusal having claimed nothing', async () => {
      const socket = connected();
      identityChecks().hasArmed.mockResolvedValueOnce(true);
      await expect(start()).rejects.toThrow(ConflictException);

      await expect(start()).resolves.toBeUndefined();

      expect(identityChecks().hasArmed).toHaveBeenCalledTimes(2);
      expect(socket.state[state]).not.toBeNull();
      expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    });
  });
});
