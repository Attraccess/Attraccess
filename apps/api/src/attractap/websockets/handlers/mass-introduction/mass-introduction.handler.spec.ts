import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MassIntroductionEndReason } from '../../../../resources/mass-introductions/dtos/massIntroductionLiveEvent.dto';
import { AttractapEventType, AuthenticatedWebSocket } from '../../websocket.types';
import { AttractapMassIntroductionHandler } from './mass-introduction.handler';

type SocketState = AuthenticatedWebSocket['state'];

describe('AttractapMassIntroductionHandler', () => {
  const READER_ID = 3;
  const SESSION_ID = 'session-1';
  const UID = '04aabbccddeeff';

  let handler: AttractapMassIntroductionHandler;
  let attractapService: { findReaderById: jest.Mock };
  let cardOperations: { verifyCard: jest.Mock };
  let websocketService: { sockets: Map<string, AuthenticatedWebSocket> };
  let massIntroductionService: {
    setReaderPort: jest.Mock;
    redeemCard: jest.Mock;
    detachReader: jest.Mock;
    finishAtReader: jest.Mock;
  };

  const makeSocket = (state: Partial<SocketState> = {}, id = 'socket-1'): AuthenticatedWebSocket =>
    ({
      id,
      readerId: READER_ID,
      sendMessage: jest.fn().mockResolvedValue(true),
      state: {
        verifiedUserId: null,
        cardRelay: true,
        enrollment: null,
        resetNfcCardData: null,
        supervisionFlow: null,
        massIntroductionFlow: null,
        ...state,
      },
    }) as unknown as AuthenticatedWebSocket;

  const sent = (socket: AuthenticatedWebSocket) =>
    (socket.sendMessage as jest.Mock).mock.calls.map(([message]) => ({
      type: message.data.type,
      payload: message.data.payload,
    }));

  const port = () => massIntroductionService.setReaderPort.mock.calls[0][0];
  const arm = (atReader?: Record<string, unknown>) =>
    port().arm({
      ...(atReader ? { atReader } : {}),
      readerId: READER_ID,
      allowedResourceIds: [42],
      sessionId: SESSION_ID,
      targetName: 'Laser',
      introducerUsername: 'tutor',
      introducerDisplayName: 'Tia Tutor',
      expiresAt: new Date(Date.now() + 60_000),
    });
  const event = (payload: unknown) => ({ type: AttractapEventType.MASS_INTRODUCTION_CANCEL, payload });

  beforeEach(() => {
    attractapService = {
      findReaderById: jest.fn().mockResolvedValue({
        id: READER_ID,
        name: 'Entrance',
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: true } },
        resources: [{ id: 42 }],
      }),
    };
    // The card proof is covered by card-relay.spec.ts and card-pending-records.spec.ts.
    cardOperations = {
      verifyCard: jest.fn().mockResolvedValue({
        ok: true,
        card: { isActive: true, user: { id: 7, username: 'alice', firstName: 'Alice', lastName: 'Liddell' } },
      }),
    };
    websocketService = { sockets: new Map() };
    massIntroductionService = {
      setReaderPort: jest.fn(),
      redeemCard: jest.fn().mockResolvedValue({
        participant: { username: 'alice', alreadyIntroduced: false },
        participantCount: 1,
      }),
      detachReader: jest.fn(),
      finishAtReader: jest.fn(),
    };

    handler = new AttractapMassIntroductionHandler();
    Object.assign(handler, {
      attractapService,
      cardOperations,
      websocketService,
      massIntroductionService,
    });
    handler.onModuleInit();
  });

  describe('arming', () => {
    it('shows the scan screen on every socket of the reader', async () => {
      const socket = makeSocket();
      websocketService.sockets.set('a', socket);

      await expect(arm()).resolves.toEqual({ readerName: 'Entrance' });

      expect(socket.state.massIntroductionFlow).toEqual({ sessionId: SESSION_ID });
      const [start] = sent(socket);
      expect(start.type).toBe(AttractapEventType.MASS_INTRODUCTION_START);
      expect(start.payload).toEqual(
        expect.objectContaining({
          sessionId: SESSION_ID,
          targetName: 'Laser',
          introducerUsername: 'tutor',
          introducerDisplayName: 'Tia Tutor',
        }),
      );
      expect(start.payload.remainingMs).toBeGreaterThan(0);
    });

    it.each(['revoked'])('refuses a %s reader and arms nothing', async (pairingState) => {
      attractapService.findReaderById.mockResolvedValue({
        id: READER_ID,
        name: 'Entrance',
        pairingState,
        firmware: { capabilities: { cardEnrollment: true } },
        resources: [{ id: 42 }],
      });
      const socket = makeSocket();
      websocketService.sockets.set('a', socket);

      await expect(arm()).rejects.toThrow(new BadRequestException('READER_NOT_PAIRED'));
      expect(socket.state.massIntroductionFlow).toBeFalsy();
      expect(socket.sendMessage).not.toHaveBeenCalled();
    });

    it('refuses readers that are not linked to the target', async () => {
      attractapService.findReaderById.mockResolvedValue({
        id: READER_ID,
        name: 'Front door',
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: true } },
        resources: [{ id: 99 }],
      });
      const socket = makeSocket();
      websocketService.sockets.set('a', socket);

      await expect(arm()).rejects.toBeInstanceOf(ForbiddenException);
      expect(socket.sendMessage).not.toHaveBeenCalled();
    });

    it('rejects readers whose firmware lacks the capability', async () => {
      attractapService.findReaderById.mockResolvedValue({
        id: READER_ID,
        pairingState: 'paired',
        firmware: { capabilities: {} },
      });
      websocketService.sockets.set('a', makeSocket());

      await expect(arm()).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects readers on firmware that cannot relay card commands, also when only one socket lacks it', async () => {
      websocketService.sockets.set('a', makeSocket());
      websocketService.sockets.set('b', makeSocket({ cardRelay: false }));

      await expect(arm()).rejects.toThrow(new BadRequestException('READER_FIRMWARE_UPDATE_REQUIRED'));
      expect(websocketService.sockets.get('a').state.massIntroductionFlow).toBeFalsy();
    });

    it('rejects unknown and offline readers', async () => {
      await expect(arm()).rejects.toBeInstanceOf(BadRequestException);
      attractapService.findReaderById.mockResolvedValue(null);
      await expect(arm()).rejects.toBeInstanceOf(NotFoundException);
    });

    it.each<[string, Partial<SocketState>]>([
      ['mass introduction', { massIntroductionFlow: { sessionId: 'other' } }],
      [
        'supervision',
        { supervisionFlow: { resourceId: 1, requesterUserId: 1, requestId: 'r', approvedSupervisorUserId: null } },
      ],
      [
        'card enrollment',
        { enrollment: { userId: 1, auditPrincipal: { userId: 1, authenticationMethod: 'session' } } },
      ],
    ])('refuses a reader busy with %s', async (_name, state) => {
      websocketService.sockets.set('a', makeSocket(state));

      await expect(arm()).rejects.toBeInstanceOf(ConflictException);
    });

    it('tells a reader that started it how people join by phone', async () => {
      const socket = makeSocket();
      websocketService.sockets.set('a', socket);

      await arm({
        requestId: 12,
        joinUrl: 'https://example.test/resources/42?massIntroduction=abc',
        codes: ['111111', '222222'],
        firstCodeEndsAt: Date.now() + 9_000,
      });

      const { payload } = sent(socket)[0];
      expect(payload).toMatchObject({
        startedAtReader: true,
        requestId: 12,
        joinUrl: 'https://example.test/resources/42?massIntroduction=abc',
        codes: ['111111', '222222'],
      });
      expect(payload.codeChangesInMs).toBeGreaterThan(8_000);
      expect(payload.codeChangesInMs).toBeLessThanOrEqual(9_000);
    });

    it('shows who joined by phone on the reader that shows the session', async () => {
      const socket = makeSocket();
      const other = makeSocket({}, 'socket-2');
      websocketService.sockets.set('a', socket);
      await arm();
      websocketService.sockets.set('b', other);

      const joined = {
        sessionId: SESSION_ID,
        displayName: 'Alex Novak',
        alreadyIntroduced: false,
        participantCount: 3,
      };
      port().joined({ readerId: READER_ID, ...joined });

      expect(sent(socket).at(-1)).toEqual({ type: AttractapEventType.MASS_INTRODUCTION_UPDATE, payload: joined });
      expect(sent(other)).toEqual([]);
    });

    it('releases the reader when it never acknowledges the start', async () => {
      const socket = makeSocket();
      (socket.sendMessage as jest.Mock).mockResolvedValue(false);
      websocketService.sockets.set('a', socket);

      await expect(arm()).rejects.toBeInstanceOf(BadRequestException);
      expect(socket.state.massIntroductionFlow).toBeNull();
    });

    it('reports a reader that refused the start while it was being acknowledged', async () => {
      const socket = makeSocket();
      (socket.sendMessage as jest.Mock).mockImplementation(async () => {
        await handler.handleCancel(socket, event({ sessionId: SESSION_ID }));
        return true;
      });
      websocketService.sockets.set('a', socket);

      await expect(arm()).rejects.toBeInstanceOf(ConflictException);
    });

    it('returns the reader to normal when the session ends', async () => {
      const socket = makeSocket();
      websocketService.sockets.set('a', socket);
      await arm();

      port().disarm({ readerId: READER_ID, sessionId: SESSION_ID, reason: MassIntroductionEndReason.EXPIRED });

      expect(socket.state.massIntroductionFlow).toBeNull();
      expect(sent(socket).at(-1)).toEqual({
        type: AttractapEventType.MASS_INTRODUCTION_END,
        payload: { sessionId: SESSION_ID, reason: MassIntroductionEndReason.EXPIRED },
      });
    });
  });

  describe('ending at the reader', () => {
    const finish = (socket: AuthenticatedWebSocket, sessionId = SESSION_ID) =>
      handler.handleFinish(socket, { type: AttractapEventType.MASS_INTRODUCTION_FINISH, payload: { sessionId } });

    it('ends the session, whose summary reaches the reader once', async () => {
      const socket = makeSocket();
      websocketService.sockets.set('a', socket);
      await arm();
      const summary = { participantCount: 1, participants: [{ displayName: 'Alex Novak', alreadyIntroduced: false }] };
      massIntroductionService.finishAtReader.mockImplementation(async () =>
        port().disarm({
          readerId: READER_ID,
          sessionId: SESSION_ID,
          reason: MassIntroductionEndReason.CANCELLED,
          summary,
        }),
      );

      await finish(socket);

      expect(massIntroductionService.finishAtReader).toHaveBeenCalledWith(SESSION_ID, READER_ID);
      expect(sent(socket).filter(({ type }) => type === AttractapEventType.MASS_INTRODUCTION_END)).toEqual([
        {
          type: AttractapEventType.MASS_INTRODUCTION_END,
          payload: { sessionId: SESSION_ID, reason: MassIntroductionEndReason.CANCELLED, ...summary },
        },
      ]);
    });

    it('answers for a session that is gone without touching the one shown now', async () => {
      const socket = makeSocket({ massIntroductionFlow: { sessionId: 'newer' } });

      await finish(socket);

      expect(massIntroductionService.finishAtReader).not.toHaveBeenCalled();
      expect(socket.state.massIntroductionFlow).toEqual({ sessionId: 'newer' });
      expect(sent(socket)).toEqual([
        {
          type: AttractapEventType.MASS_INTRODUCTION_END,
          payload: { sessionId: SESSION_ID, reason: MassIntroductionEndReason.CANCELLED },
        },
      ]);
    });
  });

  describe('card taps', () => {
    const tap = (socket: AuthenticatedWebSocket, sessionId = SESSION_ID) =>
      handler.handleCardDetected(socket, { uid: UID, detectionId: 1 }, sessionId);

    it('introduces the owner of a card the server verified', async () => {
      const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });

      await tap(socket);

      expect(cardOperations.verifyCard).toHaveBeenCalledWith(socket, 'mass-introduction', { uid: UID, detectionId: 1 });
      expect(sent(socket)).toEqual([
        {
          type: AttractapEventType.MASS_INTRODUCTION_RESULT,
          payload: {
            sessionId: SESSION_ID,
            success: true,
            username: 'alice',
            displayName: 'Alice Liddell',
            alreadyIntroduced: false,
            participantCount: 1,
          },
        },
      ]);
      expect(massIntroductionService.redeemCard).toHaveBeenCalledWith(SESSION_ID, READER_ID, {
        id: 7,
        username: 'alice',
        firstName: 'Alice',
        lastName: 'Liddell',
      });
    });

    it.each(['CARD_NOT_FOUND', 'CARD_NOT_ACTIVE', 'CARD_AUTHENTICATION_FAILED'])(
      'introduces nobody when the card check ends with %s',
      async (error) => {
        cardOperations.verifyCard.mockResolvedValueOnce({ ok: false, error });
        const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });

        await tap(socket);

        expect(massIntroductionService.redeemCard).not.toHaveBeenCalled();
        expect(sent(socket)[0].payload).toEqual({ sessionId: SESSION_ID, success: false, error });
      },
    );

    it('rejects taps for a session the reader is not showing', async () => {
      const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });

      await tap(socket, 'stale');

      expect(cardOperations.verifyCard).not.toHaveBeenCalled();
      expect(sent(socket)[0].payload).toEqual({
        sessionId: 'stale',
        success: false,
        error: 'NO_MASS_INTRODUCTION_IN_PROGRESS',
      });
    });

    it('reports a session that ended while the card was checked', async () => {
      const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });
      cardOperations.verifyCard.mockImplementationOnce(async () => {
        socket.state.massIntroductionFlow = null;
        return { ok: true, card: { isActive: true, user: { id: 7, username: 'alice' } } };
      });

      await tap(socket);

      expect(massIntroductionService.redeemCard).not.toHaveBeenCalled();
      expect(sent(socket).at(-1)?.payload).toEqual({
        sessionId: SESSION_ID,
        success: false,
        error: 'NO_MASS_INTRODUCTION_IN_PROGRESS',
      });
    });

    it('reports a session that ended while the owner was being introduced', async () => {
      massIntroductionService.redeemCard.mockRejectedValue(new NotFoundException());
      const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });

      await tap(socket);

      expect(sent(socket).at(-1)?.payload).toEqual({
        sessionId: SESSION_ID,
        success: false,
        error: 'NO_MASS_INTRODUCTION_IN_PROGRESS',
      });
    });
  });

  describe('leaving', () => {
    it('ignores a cancel for a session the reader is not showing', async () => {
      const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });

      // E.g. the reader refusing an older start after it was re-armed for this session.
      await handler.handleCancel(socket, event({ sessionId: 'older-session' }));

      expect(socket.state.massIntroductionFlow).toEqual({ sessionId: SESSION_ID });
      expect(massIntroductionService.detachReader).not.toHaveBeenCalled();
    });

    it('detaches the reader from the session when it cancels', async () => {
      const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });

      await handler.handleCancel(socket, event({ sessionId: SESSION_ID }));

      expect(socket.state.massIntroductionFlow).toBeNull();
      expect(massIntroductionService.detachReader).toHaveBeenCalledWith(SESSION_ID, READER_ID);
    });

    it('uses the reader id captured before disconnect cleanup cleared it', () => {
      const socket = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } });
      socket.readerId = null;

      handler.cancelForSocket(socket, READER_ID);

      expect(massIntroductionService.detachReader).toHaveBeenCalledWith(SESSION_ID, READER_ID);
    });

    it('keeps the session attached while another socket of the reader still shows it', () => {
      const leaving = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } }, 'a');
      const staying = makeSocket({ massIntroductionFlow: { sessionId: SESSION_ID } }, 'b');
      websocketService.sockets.set('a', leaving);
      websocketService.sockets.set('b', staying);

      handler.cancelForSocket(leaving);

      expect(massIntroductionService.detachReader).not.toHaveBeenCalled();
    });
  });
});
