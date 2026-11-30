import { registerAttractapSupervisionHandlerFixture } from './handler.test-fixture';
import type { SocketState } from './handler.test-fixture';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AttractapEventType, AuthenticatedWebSocket } from '../../websocket.types';
import { ReleaseOutcome, ResourceType, SupervisionMode, type ReleaseDecision } from '@attraccess/application-models';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { ReaderSupervisionCallbacks } from '../../../../resources/supervision/supervision.types';
import { ReleaseDecisionService } from '../../../../resources/release-decisions/release-decision.service';
import type { ReleaseDecisionStore } from '../../../../resources/release-decisions/release-decision-store.port';
import { ResourceReleaseDecisionEvent } from '../../../../resources/release-decisions/release-decision.event';

// What SupervisionService hands to onResolved: no name parts, the display name already computed.
const RESOLVED_SUPERVISOR = { id: 2, username: 'supervisor', displayName: 'Sue Pervisor' };

describe('AttractapSupervisionHandler', () => {
  const fixture = registerAttractapSupervisionHandlerFixture();

  const lastPayload = (socket: AuthenticatedWebSocket) =>
    (socket.sendMessage as jest.Mock).mock.calls.at(-1)?.[0].data.payload;
  const lastMessage = (socket: AuthenticatedWebSocket) => (socket.sendMessage as jest.Mock).mock.calls.at(-1)?.[0].data;

  describe('armReader', () => {
    it('arms every socket of the reader and tells it to wait for a card', async () => {
      const socket = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', socket);

      await fixture.arm();

      expect(socket.state.supervisionFlow).toEqual({
        resourceId: fixture.RESOURCE_ID,
        requesterUserId: fixture.requester.id,
        requestId: 'req-1',
        approvedSupervisorUserId: null,
        webInitiated: true,
      });
      expect(socket.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ type: AttractapEventType.SUPERVISION_START }),
        }),
      );
    });

    it('names the requester by username and display name', async () => {
      const socket = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', socket);

      await fixture.arm();

      expect(lastPayload(socket)).toMatchObject({
        requesterUsername: 'requester',
        requesterDisplayName: 'Rita Requester',
      });
    });

    it('names the approving supervisor by username and display name when the request resolves', async () => {
      const socket = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', socket);
      const callbacks = (await fixture.arm()) as ReaderSupervisionCallbacks;

      callbacks.onResolved({} as never, RESOLVED_SUPERVISOR);

      expect(lastPayload(socket)).toEqual({
        success: true,
        resourceId: fixture.RESOURCE_ID,
        supervisorUsername: 'supervisor',
        supervisorDisplayName: 'Sue Pervisor',
      });
    });

    // Regression: verifiedUserId is a sticky record of the last card ever tapped, cleared
    // only by the enrollment paths. Keying "busy" on it made every reader in real use permanently
    // unavailable, which took the whole feature offline.
    it('arms a reader that has been tapped before but is otherwise idle', async () => {
      const socket = fixture.makeSocket({ verifiedUserId: 99 });
      fixture.websocketService.sockets.set('a', socket);

      await expect(fixture.arm()).resolves.toBeDefined();
      expect(socket.state.supervisionFlow).not.toBeNull();
    });

    it.each([
      ['enrollment', { enrollment: { userId: 1, auditPrincipal: { userId: 1, authenticationMethod: 'session' } } }],
      [
        'a card reset',
        { resetNfcCardData: { cardId: 1, auditPrincipal: { userId: 1, authenticationMethod: 'session' } } },
      ],
      [
        'another supervision flow',
        { supervisionFlow: { resourceId: 1, requesterUserId: 1, requestId: 'other', approvedSupervisorUserId: null } },
      ],
    ])('refuses a reader busy with %s', async (_label, state) => {
      fixture.websocketService.sockets.set('a', fixture.makeSocket(state as Partial<SocketState>));

      await expect(fixture.arm()).rejects.toBeInstanceOf(ConflictException);
    });

    it('refuses a reader whose resource has a session in progress', async () => {
      fixture.websocketService.sockets.set('a', fixture.makeSocket());
      fixture.resourceUsageService.getActiveSessionsForResource.mockResolvedValueOnce([{ id: 5 }]);

      await expect(fixture.arm()).rejects.toBeInstanceOf(ConflictException);
    });

    it('arms while a slot is free on a machine with parallel sessions', async () => {
      fixture.websocketService.sockets.set('a', fixture.makeSocket());
      fixture.attractapService.findReaderById.mockResolvedValueOnce({
        id: fixture.READER_ID,
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: true } },
        resources: [{ id: 5, type: 'machine', maxParallelSessions: 2 }],
      });
      fixture.resourceUsageService.getActiveSessionsForResource.mockResolvedValueOnce([{ id: 5 }]);

      await expect(fixture.arm()).resolves.toBeDefined();
    });

    it('refuses when every slot of a machine with parallel sessions is taken', async () => {
      const socket = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', socket);
      fixture.attractapService.findReaderById.mockResolvedValueOnce({
        id: fixture.READER_ID,
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: true } },
        resources: [{ id: 5, type: 'machine', maxParallelSessions: 2 }],
      });
      fixture.resourceUsageService.getActiveSessionsForResource.mockResolvedValueOnce([{ id: 5 }, { id: 6 }]);

      await expect(fixture.arm()).rejects.toThrow('The selected reader has a session in progress');
      expect(socket.state.supervisionFlow ?? null).toBeNull();
    });

    it('refuses an offline reader', async () => {
      await expect(fixture.arm()).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['revoked'])('refuses a %s reader and arms nothing', async (pairingState) => {
      fixture.attractapService.findReaderById.mockResolvedValueOnce({
        id: fixture.READER_ID,
        pairingState,
        firmware: { capabilities: { cardEnrollment: true } },
        resources: [{ id: fixture.RESOURCE_ID }],
      });
      const socket = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', socket);

      await expect(fixture.arm()).rejects.toThrow('READER_NOT_PAIRED');
      expect(socket.state.supervisionFlow).toBeNull();
      expect(socket.sendMessage).not.toHaveBeenCalled();
    });

    it('refuses a reader on firmware that cannot relay card commands, also when only one socket lacks it', async () => {
      fixture.websocketService.sockets.set('a', fixture.makeSocket());
      fixture.websocketService.sockets.set('b', fixture.makeSocket({ cardRelay: false }));

      await expect(fixture.arm()).rejects.toThrow(new BadRequestException('READER_FIRMWARE_UPDATE_REQUIRED'));
      expect(fixture.websocketService.sockets.get('a').state.supervisionFlow).toBeFalsy();
    });

    it('refuses a reader with no display', async () => {
      fixture.websocketService.sockets.set('a', fixture.makeSocket());
      fixture.attractapService.findReaderById.mockResolvedValueOnce({
        id: fixture.READER_ID,
        pairingState: 'paired',
        firmware: { capabilities: { cardEnrollment: false } },
        resources: [],
      });

      await expect(fixture.arm()).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses an unknown reader', async () => {
      fixture.attractapService.findReaderById.mockResolvedValueOnce(undefined);

      await expect(fixture.arm()).rejects.toBeInstanceOf(NotFoundException);
    });

    // sendMessage resolves false after exhausting its ACK retries rather than throwing, so a reader
    // that is connected but not listening used to arm "successfully" — 200 plus a 30s countdown at a
    // screen that never appeared.
    it('refuses a reader that never acknowledges, and leaves no flow behind', async () => {
      const socket = fixture.makeSocket();
      (socket.sendMessage as jest.Mock).mockResolvedValue(false);
      fixture.websocketService.sockets.set('a', socket);

      await expect(fixture.arm()).rejects.toBeInstanceOf(BadRequestException);
      expect(socket.state.supervisionFlow).toBeNull();
    });

    it('arms when at least one of the reader sockets acknowledges', async () => {
      const stale = fixture.makeSocket();
      (stale.sendMessage as jest.Mock).mockResolvedValue(false);
      const live = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', stale);
      fixture.websocketService.sockets.set('b', live);

      await expect(fixture.arm()).resolves.toBeDefined();
      expect(live.state.supervisionFlow).not.toBeNull();
    });

    // The session lookup is a DB round-trip; with it after the socket check, two concurrent arms
    // both passed the check before either claimed the socket, and the second silently overwrote the
    // first — leaving the first requester with no resolution and no failure.
    it('does not let a concurrent arm overwrite an in-flight one', async () => {
      const socket = fixture.makeSocket();
      fixture.websocketService.sockets.set('a', socket);

      const results = await Promise.allSettled([fixture.arm(), fixture.arm()]);

      const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    });
  });

  describe('handleSupervisionRequest', () => {
    const request = (socket: AuthenticatedWebSocket) =>
      fixture.handler.handleSupervisionRequest(socket, {
        type: AttractapEventType.SUPERVISION_REQUEST,
        payload: { resourceId: fixture.RESOURCE_ID },
      });

    const tappedSocket = () => {
      const socket = fixture.makeSocket({ verifiedUserId: fixture.requester.id });
      fixture.usersService.findOne.mockResolvedValue(fixture.requester);
      return socket;
    };

    const errorSent = (socket: AuthenticatedWebSocket) =>
      (socket.sendMessage as jest.Mock).mock.calls.at(-1)?.[0]?.data?.payload?.error;

    it('opens the request and answers with the supervisors to broadcast to', async () => {
      const socket = tappedSocket();

      await request(socket);

      expect(fixture.supervisionService.createReaderRequest).toHaveBeenCalled();
      expect(socket.state.supervisionFlow).toMatchObject({ requestId: 'req-1', resourceId: fixture.RESOURCE_ID });
    });

    it('keeps the estimate of a reader that asks for it, so an approval on the web uses it', async () => {
      const socket = tappedSocket();
      socket.state.sessionDuration = true;

      await fixture.handler.handleSupervisionRequest(socket, {
        type: AttractapEventType.SUPERVISION_REQUEST,
        payload: { resourceId: fixture.RESOURCE_ID, estimatedDurationMinutes: 240 },
      });

      expect(fixture.supervisionService.createReaderRequest).toHaveBeenCalledWith(
        expect.objectContaining({ dto: { estimatedDurationMinutes: 240 }, canAskDuration: true }),
      );
    });

    it('refuses an estimate above the maximum before asking any supervisor', async () => {
      const socket = tappedSocket();
      socket.state.sessionDuration = true;
      const resource = await fixture.resourceReads.findResource(fixture.RESOURCE_ID);
      fixture.resourceReads.findResource.mockResolvedValue({
        ...resource,
        type: ResourceType.Machine,
        requireSessionDurationEstimate: true,
        maxSessionDurationMinutes: 60,
      });

      await fixture.handler.handleSupervisionRequest(socket, {
        type: AttractapEventType.SUPERVISION_REQUEST,
        payload: { resourceId: fixture.RESOURCE_ID, estimatedDurationMinutes: 90 },
      });

      expect(errorSent(socket)).toBe('SESSION_DURATION_ESTIMATE_EXCEEDS_MAXIMUM');
      expect(fixture.supervisionService.createReaderRequest).not.toHaveBeenCalled();
    });

    it('drops an invalid estimate and lets a reader that cannot ask fall back', async () => {
      const socket = tappedSocket();

      await fixture.handler.handleSupervisionRequest(socket, {
        type: AttractapEventType.SUPERVISION_REQUEST,
        payload: { resourceId: fixture.RESOURCE_ID, estimatedDurationMinutes: 0 },
      });

      expect(fixture.supervisionService.createReaderRequest).toHaveBeenCalledWith(
        expect.objectContaining({ dto: {}, canAskDuration: false }),
      );
    });

    it('names the approving supervisor by display name when the reader request resolves', async () => {
      const socket = tappedSocket();

      await request(socket);
      const { callbacks } = fixture.supervisionService.createReaderRequest.mock.calls[0][0] as {
        callbacks: ReaderSupervisionCallbacks;
      };
      callbacks.onResolved({} as never, RESOLVED_SUPERVISOR);

      expect(lastPayload(socket)).toEqual({
        success: true,
        resourceId: fixture.RESOURCE_ID,
        supervisorUsername: 'supervisor',
        supervisorDisplayName: 'Sue Pervisor',
      });
    });

    it('lists the eligible supervisors by username and, in the same order, by display name', async () => {
      const socket = tappedSocket();
      fixture.supervisionService.getEligibleSupervisorIds.mockResolvedValue([2]);
      fixture.usersService.findOne.mockResolvedValueOnce(fixture.requester).mockResolvedValueOnce({
        id: 2,
        username: 'supervisor',
        firstName: 'Sue',
        lastName: 'Pervisor',
      });

      await request(socket);

      expect(lastPayload(socket)).toMatchObject({
        supervisorNames: ['supervisor'],
        supervisorDisplayNames: ['Sue Pervisor'],
      });
    });

    it('refuses the request when no introducer can supervise', async () => {
      const socket = tappedSocket();
      fixture.supervisionService.getEligibleSupervisorIds.mockResolvedValue([]);

      await request(socket);

      expect(errorSent(socket)).toBe('NO_SUPERVISORS_AVAILABLE');
      expect(fixture.supervisionService.createReaderRequest).not.toHaveBeenCalled();
    });

    it('still refuses when nobody but the requester could supervise', async () => {
      const socket = tappedSocket();
      fixture.supervisionService.getEligibleSupervisorIds.mockResolvedValue([]);

      await request(socket);

      expect(errorSent(socket)).toBe('NO_SUPERVISORS_AVAILABLE');
      expect(fixture.supervisionService.createReaderRequest).not.toHaveBeenCalled();
    });

    it('answers SUPERVISION_FAILED at once when the request cannot be stored', async () => {
      const socket = tappedSocket();
      // With several instances the request lives in Valkey.
      fixture.supervisionService.createReaderRequest.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(request(socket)).resolves.toBeUndefined();

      expect(lastMessage(socket)).toEqual({
        type: AttractapEventType.SUPERVISION_REQUEST,
        payload: { error: 'SUPERVISION_FAILED' },
      });
      expect(socket.state.supervisionFlow).toBeNull();
    });

    it('refuses before anyone has tapped a card', async () => {
      const socket = fixture.makeSocket();

      await request(socket);

      expect(errorSent(socket)).toBe('USER_NOT_SET');
    });

    it('refuses a resource that does not allow supervised sessions', async () => {
      const socket = tappedSocket();
      fixture.resourceReads.findResource.mockResolvedValue({
        id: fixture.RESOURCE_ID,
        supervisionMode: SupervisionMode.INTRODUCTION_REQUIRED,
      });

      await request(socket);

      expect(errorSent(socket)).toBe('SUPERVISION_NOT_SUPPORTED');
    });

    describe('release decisions', () => {
      let decided: ReleaseDecision[];

      beforeEach(() => {
        decided = [];
        const events = new EventEmitter2();
        events.on(ResourceReleaseDecisionEvent.EVENT_NAME, (event: ResourceReleaseDecisionEvent) =>
          decided.push(event.decision),
        );
        const store = { increment: async () => true } as unknown as ReleaseDecisionStore;
        Object.assign(fixture.handler, { releaseDecisions: new ReleaseDecisionService(store, events) });
      });

      const outcomes = () => decided.map(({ outcome, reason, origin }) => [outcome, reason, origin]);
      const notPermitted = [[ReleaseOutcome.DENIED, 'not_permitted', 'supervision']];

      it('counts a resource without supervision as one not_permitted supervision decision', async () => {
        const socket = tappedSocket();
        fixture.resourceReads.findResource.mockResolvedValue({
          id: fixture.RESOURCE_ID,
          supervisionMode: SupervisionMode.INTRODUCTION_REQUIRED,
        });

        await request(socket);

        expect(errorSent(socket)).toBe('SUPERVISION_NOT_SUPPORTED');
        expect(outcomes()).toEqual(notPermitted);
        expect(decided[0]).toMatchObject({ resourceId: fixture.RESOURCE_ID, userId: fixture.requester.id });
      });

      it('counts a request nobody can supervise as one not_permitted supervision decision', async () => {
        const socket = tappedSocket();
        fixture.supervisionService.getEligibleSupervisorIds.mockResolvedValue([]);

        await request(socket);

        expect(errorSent(socket)).toBe('NO_SUPERVISORS_AVAILABLE');
        expect(outcomes()).toEqual(notPermitted);
        expect(decided[0]).toMatchObject({ resourceId: fixture.RESOURCE_ID, userId: fixture.requester.id });
      });

      it('counts nothing yet for an opened request: its approval or expiry decides it', async () => {
        await request(tappedSocket());

        expect(fixture.supervisionService.createReaderRequest).toHaveBeenCalled();
        expect(decided).toEqual([]);
      });
    });
  });

  describe('handleSupervisorCardDetected', () => {
    const present = (socket: AuthenticatedWebSocket, resourceId = fixture.RESOURCE_ID) =>
      fixture.handler.handleSupervisorCardDetected(socket, { uid: '04aabbcc', detectionId: 1 }, resourceId);

    const armedSocket = (webInitiated = false) =>
      fixture.makeSocket({
        supervisionFlow: {
          resourceId: fixture.RESOURCE_ID,
          requesterUserId: fixture.requester.id,
          requestId: 'req-1',
          approvedSupervisorUserId: null,
          ...(webInitiated ? { webInitiated: true } : {}),
        },
      });

    beforeEach(() => {
      fixture.usersService.findOne.mockResolvedValue(fixture.requester);
    });

    it('accepts a server-verified introducer card, including an applicable Resource Group introducer', async () => {
      const socket = armedSocket();

      await present(socket);

      expect(fixture.cardOperations.verifyCard).toHaveBeenCalledWith(socket, 'supervisor', {
        uid: '04aabbcc',
        detectionId: 1,
      });
      expect(fixture.resourceUsageService.validateSupervisedStart).toHaveBeenCalledWith(
        fixture.RESOURCE_ID,
        fixture.requester,
        2,
      );
      expect(socket.state.supervisionFlow).toMatchObject({ approvedSupervisorUserId: 2 });
      expect(lastPayload(socket)).toEqual({ username: 'supervisor', displayName: 'Sue Pervisor' });
    });

    it('never hands a key to the reader', async () => {
      const socket = armedSocket();

      await present(socket);

      expect(JSON.stringify((socket.sendMessage as jest.Mock).mock.calls)).not.toMatch(/"key"/);
    });

    it('approves nobody when the server could not verify the card', async () => {
      const socket = armedSocket();
      fixture.cardOperations.verifyCard.mockResolvedValueOnce({ ok: false, error: 'CARD_AUTHENTICATION_FAILED' });

      await present(socket);

      expect(socket.state.supervisionFlow).toMatchObject({ approvedSupervisorUserId: null });
      expect(fixture.resourceUsageService.validateSupervisedStart).not.toHaveBeenCalled();
      expect(lastPayload(socket)).toEqual({ error: 'CARD_AUTHENTICATION_FAILED' });
    });

    it('rejects a maintainer-only or resource-manager-only card', async () => {
      const socket = armedSocket();
      fixture.resourceUsageService.validateSupervisedStart.mockRejectedValueOnce(
        new BadRequestException('not an introducer'),
      );

      await present(socket);

      expect(socket.state.supervisionFlow).toMatchObject({ approvedSupervisorUserId: null });
      expect(lastPayload(socket)).toEqual({ error: 'SUPERVISOR_NOT_AUTHORIZED' });
    });

    it('refuses a card for a different resource than the flow', async () => {
      const socket = armedSocket();

      await present(socket, 999);

      expect(fixture.cardOperations.verifyCard).not.toHaveBeenCalled();
      expect(lastPayload(socket)).toEqual({ error: 'NO_SUPERVISION_IN_PROGRESS' });
    });

    describe('for a flow started on the web', () => {
      it('approves the pending request and leaves the reply to the armer callbacks', async () => {
        const socket = armedSocket(true);

        await present(socket);

        expect(fixture.supervisionService.approve).toHaveBeenCalledWith(
          'req-1',
          expect.objectContaining({ id: 2 }),
          null,
        );
        expect(socket.sendMessage).not.toHaveBeenCalled();
      });

      // Otherwise the requester waits out the whole TTL for a generic timeout, and the one-arm-per
      // -requester guard keeps them from retrying until it expires.
      it('cancels the pending request when approval throws', async () => {
        const socket = armedSocket(true);
        fixture.supervisionService.approve.mockRejectedValueOnce(new NotFoundException('gone'));

        await present(socket);

        expect(fixture.supervisionService.cancelReaderRequest).toHaveBeenCalledWith('req-1', expect.any(String));
        expect(socket.state.supervisionFlow).toBeNull();
      });

      it('approves nothing on a card the server could not verify', async () => {
        const socket = armedSocket(true);
        fixture.cardOperations.verifyCard.mockResolvedValueOnce({ ok: false, error: 'CARD_AUTHENTICATION_FAILED' });

        await present(socket);

        expect(fixture.supervisionService.approve).not.toHaveBeenCalled();
      });
    });
  });
});
