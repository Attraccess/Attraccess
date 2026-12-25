/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { BadRequestException } from '@nestjs/common';
import { EmulatedCard } from '../../../card-crypto/card-emulator.test-fixture';
import { createRelayReader, createServices, detect } from '../../card-relay.test-fixture';
import { AttractapEventType } from '../../websocket.types';
import { AttractapIntroductionGrantHandler } from '../introductions/introduction-grant.handler';
import { AttractapMassIntroductionHandler } from '../mass-introduction/mass-introduction.handler';
import { AttractapSupervisionHandler } from '../supervision/supervision.handler';
import { createAttractapCardHandlerFixture } from './fixtures/handler.test-fixture';
import { resetTestFixture } from './fixtures/setup.test-fixture';

const SECURE_UID = '04aabbccddee80';
const CHEAP_UID = '04a1b2c3d4e5f6';

/**
 * Deleting a user keeps their cards, and a card of a soft-deleted user loads without an owner. Every flow that
 * takes such a card must answer, and grant nothing (ATT-1809).
 */
describe('the card of a deleted person', () => {
  const scope = createAttractapCardHandlerFixture();

  beforeEach(() => resetTestFixture(scope));
  afterEach(() => jest.restoreAllMocks());

  /** A card enrolled for a user who was deleted afterwards. */
  async function ownerlessCard(kind: 'secure' | 'uid-only') {
    const services = createServices();
    services.settings.uidOnlyAllowed = true;
    const uid = kind === 'secure' ? SECURE_UID : CHEAP_UID;
    const card = kind === 'secure' ? new EmulatedCard('ntag424') : null;
    const reader = createRelayReader(card, services.conversations, 0, { readerId: 42 });
    const detection = () => ({ ...detect(uid), sak: kind === 'secure' ? 0x20 : 0x00 });
    await services.operations.enroll(reader.socket, detection(), {
      userId: services.user.id,
      auditPrincipal: { userId: services.user.id, authenticationMethod: 'session' },
    });
    expect(services.cards).toHaveLength(1);
    delete services.cards[0].user;
    const answers = () => reader.socket.sendMessage.mock.calls.map(([message]: any[]) => message.data);
    return { ...services, reader, socket: reader.socket, detection, uid, answers };
  }

  describe.each(['secure', 'uid-only'] as const)('a %s card', (kind) => {
    it('answers a tap with CARD_NOT_ACTIVE, logging nobody in', async () => {
      const context = await ownerlessCard(kind);
      (scope.handler as any).cardOperations = context.operations;
      const issue = jest.spyOn((scope.handler as any).cardSessions, 'issue');

      await scope.handler.handleCardTap(context.socket, context.detection(), 10);

      expect(context.answers()).toEqual([
        { type: AttractapEventType.CARD_AUTHENTICATION_DATA, payload: { error: 'CARD_NOT_ACTIVE' } },
      ]);
      expect(context.socket.state.verifiedUserId).toBeNull();
      expect(issue).not.toHaveBeenCalled();
    });

    it('is refused on a plugin device as CARD_NOT_ACTIVE', async () => {
      const context = await ownerlessCard(kind);
      const emulated = kind === 'secure' ? new EmulatedCard('ntag424') : null;
      if (emulated) {
        // The plugin request relays to a card holding the stored key.
        emulated.keys[context.cards[0].keyNo] = Buffer.from(
          String(context.cards[0].key).replace('encrypted:', ''),
          'hex',
        );
        emulated.keyVersions[context.cards[0].keyNo] = 0x01;
      }

      const result = await context.operations.verifyPluginCard({
        pluginId: 'p'.repeat(21),
        device: 'door',
        uid: context.uid,
        exchange: async (apdu) => new Uint8Array(emulated.transceive(Buffer.from(apdu))),
      });

      expect(result).toEqual({ ok: false, reason: 'CARD_NOT_ACTIVE' });
    });
  });

  it('refuses a supervisor tap with CARD_NOT_ACTIVE and records no approval', async () => {
    const context = await ownerlessCard('secure');
    const validateSupervisedStart = jest.fn();
    const handler = Object.assign(new AttractapSupervisionHandler(), {
      cardOperations: context.operations,
      usersService: { findOne: jest.fn().mockResolvedValue({ id: 1 }) },
      resourceUsageService: { validateSupervisedStart },
    });
    const flow = { resourceId: 10, requesterUserId: 1, approvedSupervisorUserId: null, webInitiated: false };
    context.socket.state.supervisionFlow = flow;

    await handler.handleSupervisorCardDetected(context.socket, context.detection(), 10);

    expect(context.answers()).toEqual([
      {
        type: AttractapEventType.SUPERVISOR_CARD_AUTHENTICATION_DATA,
        payload: { error: 'CARD_NOT_ACTIVE' },
      },
    ]);
    expect(context.socket.state.supervisionFlow).toBe(flow);
    expect(validateSupervisedStart).not.toHaveBeenCalled();
  });

  it('refuses a mass introduction with CARD_NOT_ACTIVE and introduces nobody', async () => {
    const context = await ownerlessCard('secure');
    const redeemCard = jest.fn();
    const handler = Object.assign(new AttractapMassIntroductionHandler(), {
      cardOperations: context.operations,
      massIntroductionService: { redeemCard },
    });
    context.socket.state.massIntroductionFlow = { sessionId: 'session-1' };

    await handler.handleCardDetected(context.socket, context.detection(), 'session-1');

    expect(context.answers()).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ success: false, error: 'CARD_NOT_ACTIVE' }),
      }),
    ]);
    expect(redeemCard).not.toHaveBeenCalled();
  });

  it('refuses an introduction grant with CARD_NOT_ACTIVE and opens none', async () => {
    const context = await ownerlessCard('secure');
    const handler = Object.assign(new AttractapIntroductionGrantHandler(), {
      cardOperations: context.operations,
      cardSessions: { resume: jest.fn() },
      resourceActionGuard: { validateResourceAction: jest.fn().mockResolvedValue(true) },
    });
    jest.spyOn(handler as any, 'mayIntroduce').mockResolvedValue(true);
    context.socket.state.verifiedUserId = 7;

    await handler.handleCardDetected(context.socket, context.detection(), 10, 'card-session');

    expect(context.answers()).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ error: 'CARD_NOT_ACTIVE' }) }),
    ]);
    expect(context.socket.state.introductionGrant).toBeNull();
  });

  it('cannot be reset: refused before the reader is claimed, which stays free', async () => {
    const socket = scope.createMockSocket();
    scope.websocketService.sockets.set(socket.id, socket);
    scope.attractapService.getNFCCardByID.mockResolvedValue({ id: 7, uid: SECURE_UID, type: 'aes', keyNo: 1 });
    const claim = jest.spyOn((scope.handler as any).screen, 'claim');

    await expect(scope.handler.startResetOfNfcCard({ readerId: 42, userId: 1, cardId: 7 })).rejects.toThrow(
      new BadRequestException('CARD_OWNER_DELETED'),
    );

    expect(claim).not.toHaveBeenCalled();
    expect(socket.state.resetNfcCardData).toBeNull();
    expect(socket.sendMessage).not.toHaveBeenCalled();
    await scope.handler.startEnrollOfNewNfcCard({ readerId: 42, userId: 1 });
    expect(socket.state.enrollment).not.toBeNull();
  });
});
