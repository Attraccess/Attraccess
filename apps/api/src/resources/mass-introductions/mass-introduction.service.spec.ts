import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ResourceIntroductionsService } from '../introductions/resouceIntroductions.service';
import { ResourceIntroducersService } from '../introducers/resourceIntroducers.service';
import { ResourceGroupsIntroductionsService } from '../groups/introductions/resourceGroups.introductions.service';
import { ResourceGroupsIntroducersService } from '../groups/introducers/resourceGroups.introducers.service';
import { ResourceRetrainingService } from '../retraining/resourceRetraining.service';
import { RbacService } from '../../users-and-auth/rbac/rbac.service';
import { currentMassIntroductionCode } from './mass-introduction-codes';
import { MASS_INTRODUCTION_TARGET_STORE } from './mass-introduction-target-store.port';
import { MassIntroductionLiveService } from './mass-introduction-live.service';
import { MassIntroductionService } from './mass-introduction.service';
import { MassIntroductionReaderPort } from './mass-introduction.types';
import { MassIntroductionEndReason, MassIntroductionLiveEventType } from './dtos/massIntroductionLiveEvent.dto';
import {
  MassIntroductionMethod,
  MassIntroductionReaderState,
  MassIntroductionTargetType,
} from './dtos/massIntroductionSession.dto';

describe('MassIntroductionService', () => {
  let service: MassIntroductionService;
  let resourceIntroductions: { grant: jest.Mock };
  let resourceIntroducers: { isIntroducer: jest.Mock };
  let groupIntroductions: { grant: jest.Mock };
  let groupIntroducers: { isIntroducer: jest.Mock };
  let live: { emitToIntroducer: jest.Mock };
  let retraining: { hasCurrentResourceIntroduction: jest.Mock; getGroupRetrainingStatus: jest.Mock };
  let permissions: Set<string>;
  let readerPort: { arm: jest.Mock; joined: jest.Mock; disarm: jest.Mock };

  const introducer = {
    id: 1,
    username: 'tutor',
    authenticationMethod: 'session',
    effectivePermissions: new Set<string>(),
  } as unknown as AuthenticatedUser;
  const admin = {
    id: 9,
    username: 'admin',
    authenticationMethod: 'session',
    effectivePermissions: new Set(['resources.access.manage']),
  } as unknown as AuthenticatedUser;
  const alice = { id: 7, username: 'alice' };
  const bob = { id: 8, username: 'bob' };

  /** Scan the QR code and type the code shown next to it, as the signed-in participant. */
  const scan = (session: { publicId: string; code: string }, user: { id: number; username: string }) =>
    service.redeem(session.publicId, session.code, user);

  const eventsOfType = (type: MassIntroductionLiveEventType) =>
    live.emitToIntroducer.mock.calls
      .filter(([, event]) => event.type === type)
      .map(([userId, event]) => ({
        userId,
        ...event,
      }));

  beforeEach(async () => {
    resourceIntroductions = {
      grant: jest.fn().mockResolvedValue({}),
    };
    resourceIntroducers = { isIntroducer: jest.fn().mockResolvedValue(true) };
    groupIntroductions = {
      grant: jest.fn().mockResolvedValue({}),
    };
    groupIntroducers = { isIntroducer: jest.fn().mockResolvedValue(true) };
    live = { emitToIntroducer: jest.fn() };
    retraining = {
      hasCurrentResourceIntroduction: jest.fn().mockResolvedValue(false),
      getGroupRetrainingStatus: jest.fn().mockResolvedValue({ hasIntroduction: false, isDue: false }),
    };
    permissions = new Set(['resources.access.manage']);
    readerPort = {
      arm: jest.fn().mockResolvedValue({ readerName: 'Entrance' }),
      joined: jest.fn(),
      disarm: jest.fn(),
    };

    const module = await Test.createTestingModule({
      providers: [
        MassIntroductionService,
        { provide: ResourceIntroductionsService, useValue: resourceIntroductions },
        { provide: ResourceIntroducersService, useValue: resourceIntroducers },
        { provide: ResourceGroupsIntroductionsService, useValue: groupIntroductions },
        { provide: ResourceGroupsIntroducersService, useValue: groupIntroducers },
        { provide: MassIntroductionLiveService, useValue: live },
        { provide: ResourceRetrainingService, useValue: retraining },
        { provide: RbacService, useValue: { getEffectivePermissions: jest.fn(async () => permissions) } },
        {
          provide: MASS_INTRODUCTION_TARGET_STORE,
          useValue: {
            // Machine 404 does not exist.
            findResourceName: jest.fn((id: number) => Promise.resolve(id === 404 ? null : { id, name: 'Laser' })),
            findGroupName: jest.fn((id: number) => Promise.resolve({ id, name: 'Wood shop' })),
            // Resources of a group (group 3 holds resources 5 and 6).
            resourceIdsOfGroup: jest.fn(() => Promise.resolve([5, 6])),
          },
        },
      ],
    }).compile();

    service = module.get(MassIntroductionService);
    service.setReaderPort(readerPort as MassIntroductionReaderPort);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('started at the reader', () => {
    const startAtReader = (dto: { resourceId?: number; resourceGroupId?: number } = { resourceId: 5 }) =>
      service.start(introducer, { ...dto, readerId: 3 }, { appUrl: 'https://example.test', requestId: 8 });

    it('gives the reader the address of the QR code and every code in order', async () => {
      jest.useFakeTimers({ now: new Date('2026-01-01T12:00:04Z'), doNotFake: ['nextTick', 'setImmediate'] });
      const session = await startAtReader();

      const { atReader } = readerPort.arm.mock.calls[0][0];
      expect(atReader.requestId).toBe(8);
      expect(atReader.joinUrl).toBe(`https://example.test/resources/5?massIntroduction=${session.publicId}`);
      expect(atReader.firstCodeEndsAt).toBe(session.codeRefreshAt.getTime());
      for (const minutes of [0, 7, 14.9]) {
        const at = Date.now() + minutes * 60_000;
        const index = Math.floor((at - (atReader.firstCodeEndsAt - atReader.codePeriodMs)) / atReader.codePeriodMs);
        // Redeeming alone would also accept the code before it.
        const secret = (await service['store'].get(session.id)).codeSecret;
        expect(atReader.codes[index]).toBe(currentMassIntroductionCode(secret, at).code);
        await expect(
          service.redeem(session.publicId, atReader.codes[index], { id: 100 + minutes, username: 'x' }, at),
        ).resolves.toMatchObject({ alreadyIntroduced: false });
      }
    });

    it('points a group at the resource overview, and has no address without a public one', async () => {
      const group = await startAtReader({ resourceGroupId: 3 });
      expect(readerPort.arm.mock.calls[0][0].atReader.joinUrl).toBe(
        `https://example.test/resources?massIntroduction=${group.publicId}`,
      );
      await service.start(introducer, { resourceId: 6, readerId: 4 }, { appUrl: null });
      expect(readerPort.arm.mock.calls[1][0].atReader.joinUrl).toBeNull();
    });

    it('tells the reader who joined by phone, but not who tapped a card there', async () => {
      const session = await startAtReader();
      await service.redeemCard(session.id, 3, bob);
      expect(readerPort.joined).not.toHaveBeenCalled();

      await scan(session, alice);
      expect(readerPort.joined).toHaveBeenCalledWith({
        readerId: 3,
        sessionId: session.id,
        displayName: 'alice',
        alreadyIntroduced: false,
        participantCount: 2,
      });
    });

    it('ends for everybody with a summary when somebody ends it at the reader', async () => {
      const session = await startAtReader();
      await scan(session, alice);

      await service.finishAtReader(session.id, 3);

      expect(readerPort.disarm).toHaveBeenCalledWith({
        readerId: 3,
        sessionId: session.id,
        reason: MassIntroductionEndReason.CANCELLED,
        summary: { participantCount: 1, participants: [{ displayName: 'alice', alreadyIntroduced: false }] },
      });
      await expect(scan(session, bob)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('expires with a summary that names eight and counts all', async () => {
      const session = await startAtReader();
      for (let id = 100; id < 109; id++) await scan(session, { id, username: `user-${id}` });

      await service['end'](session.id, MassIntroductionEndReason.EXPIRED);

      const { reason, summary } = readerPort.disarm.mock.calls[0][0];
      expect(reason).toBe(MassIntroductionEndReason.EXPIRED);
      expect(summary.participantCount).toBe(9);
      expect(summary.participants).toHaveLength(8);
    });

    it('ends when the reader is lost: nobody else has its QR code', async () => {
      const session = await startAtReader();
      await service.detachReader(session.id, 3);
      await expect(scan(session, bob)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('only takes the reader out of a session that was started on the web', async () => {
      const session = await service.start(introducer, { resourceId: 5, readerId: 3 });
      expect(readerPort.arm.mock.calls[0][0].atReader).toBeUndefined();

      await service.finishAtReader(session.id, 3);

      expect(readerPort.disarm).not.toHaveBeenCalled();
      await scan(session, alice);
      expect(readerPort.joined).not.toHaveBeenCalled();
    });
  });

  it('requires exactly one target', async () => {
    await expect(service.start(introducer, {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.start(introducer, { resourceId: 1, resourceGroupId: 2 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('only lets introducers or access managers start a session', async () => {
    resourceIntroducers.isIntroducer.mockResolvedValue(false);
    await expect(service.start(introducer, { resourceId: 5 })).rejects.toBeInstanceOf(ForbiddenException);

    const session = await service.start(admin, { resourceId: 5 });
    expect(session.target).toEqual({ type: MassIntroductionTargetType.RESOURCE, id: 5, name: 'Laser' });
  });

  it('answers a missing machine like one the caller does not introduce, unless they manage access (ATT-843)', async () => {
    await expect(service.start(introducer, { resourceId: 404 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.start(admin, { resourceId: 404 })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('introduces QR participants on behalf of the introducer and reports them live', async () => {
    const session = await service.start(introducer, { resourceId: 5 });

    const result = await scan(session, alice);

    expect(result).toEqual({
      target: { type: MassIntroductionTargetType.RESOURCE, id: 5, name: 'Laser' },
      alreadyIntroduced: false,
    });
    expect(resourceIntroductions.grant).toHaveBeenCalledWith(5, alice.id, undefined, {
      tutorUserId: introducer.id,
      performedByUserId: introducer.id,
      authenticationMethod: 'session',
      apiTokenId: null,
    });
    const [update] = eventsOfType(MassIntroductionLiveEventType.UPDATED);
    expect(update.userId).toBe(introducer.id);
    expect(update.session.participants).toEqual([
      expect.objectContaining({ userId: alice.id, username: 'alice', method: MassIntroductionMethod.QR }),
    ]);
    expect((await service.get(session.id, introducer.id)).participants).toHaveLength(1);
  });

  it('grants once per participant, even for concurrent scans', async () => {
    const session = await service.start(introducer, { resourceId: 5 });

    await Promise.all([scan(session, alice), scan(session, alice)]);
    await scan(session, alice);

    expect(resourceIntroductions.grant).toHaveBeenCalledTimes(1);
    expect(eventsOfType(MassIntroductionLiveEventType.UPDATED)).toHaveLength(1);
  });

  it('records already-introduced participants without granting again', async () => {
    retraining.hasCurrentResourceIntroduction.mockResolvedValue(true);
    const session = await service.start(introducer, { resourceId: 5 });

    const result = await scan(session, alice);

    expect(result.alreadyIntroduced).toBe(true);
    expect(resourceIntroductions.grant).not.toHaveBeenCalled();
    expect((await service.get(session.id, introducer.id)).participants[0].alreadyIntroduced).toBe(true);
  });

  it('uses the group services for resource-group sessions', async () => {
    const session = await service.start(introducer, { resourceGroupId: 3 });
    await scan(session, alice);

    expect(groupIntroducers.isIntroducer).toHaveBeenCalledWith({ groupId: 3, userId: introducer.id });
    expect(groupIntroductions.grant).toHaveBeenCalledWith(3, alice.id, undefined, expect.any(Object));
    expect(resourceIntroductions.grant).not.toHaveBeenCalled();
  });

  it('rejects unknown sessions', async () => {
    await expect(service.redeem('not-a-session', '123456', alice)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('expires after 15 minutes: the token stops working and the reader is released', async () => {
    jest.useFakeTimers();
    const session = await service.start(introducer, { resourceId: 5, readerId: 3 });

    jest.advanceTimersByTime(MassIntroductionService.TTL_MS);

    await expect(scan(session, alice)).rejects.toBeInstanceOf(NotFoundException);
    expect(readerPort.disarm).toHaveBeenCalledWith({
      readerId: 3,
      sessionId: session.id,
      reason: MassIntroductionEndReason.EXPIRED,
    });
    expect(eventsOfType(MassIntroductionLiveEventType.ENDED)).toEqual([
      expect.objectContaining({ sessionId: session.id, reason: MassIntroductionEndReason.EXPIRED }),
    ]);
  });

  it('lets only the owner read or cancel a session', async () => {
    const session = await service.start(introducer, { resourceId: 5, readerId: 3 });

    await expect(service.get(session.id, admin.id)).rejects.toThrow(NotFoundException);
    await expect(service.cancel(session.id, admin.id)).rejects.toThrow(NotFoundException);

    await service.cancel(session.id, introducer.id);

    expect(readerPort.disarm).toHaveBeenCalledWith(
      expect.objectContaining({ readerId: 3, reason: MassIntroductionEndReason.CANCELLED }),
    );
    await expect(scan(session, alice)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('fails fast and leaves no session behind when the reader cannot be armed', async () => {
    readerPort.arm.mockRejectedValue(new ConflictException('busy'));

    await expect(service.start(introducer, { resourceId: 5, readerId: 3 })).rejects.toBeInstanceOf(ConflictException);

    expect(live.emitToIntroducer).not.toHaveBeenCalled();
    // Starting again works, so nothing was left registered.
    readerPort.arm.mockResolvedValue({ readerName: 'Entrance' });
    await expect(service.start(introducer, { resourceId: 5, readerId: 3 })).resolves.toBeDefined();
  });

  it('disarms the reader and ends the session when the store fails after arming', async () => {
    const store = (service as unknown as { store: { attachReader: () => Promise<boolean> } }).store;
    jest.spyOn(store, 'attachReader').mockRejectedValueOnce(new Error('database down'));

    await expect(service.start(introducer, { resourceId: 5, readerId: 3 })).rejects.toThrow('database down');

    expect(readerPort.disarm).toHaveBeenCalledWith(
      expect.objectContaining({ readerId: 3, reason: MassIntroductionEndReason.CANCELLED }),
    );
    const [{ sessionId }] = readerPort.disarm.mock.calls.at(-1) as [{ sessionId: string }];
    await expect(service.get(sessionId, introducer.id)).rejects.toBeInstanceOf(NotFoundException);
    // Ended quietly: the introducer's start failed, there is nothing to tell them live.
    expect(eventsOfType(MassIntroductionLiveEventType.ENDED)).toEqual([]);
  });

  it('keeps the running session when its replacement cannot arm the reader', async () => {
    const running = await service.start(introducer, { resourceId: 5 });
    readerPort.arm.mockRejectedValueOnce(new ConflictException('busy'));

    await expect(service.start(introducer, { resourceId: 5, readerId: 4 })).rejects.toBeInstanceOf(ConflictException);

    expect((await service.get(running.id, introducer.id)).id).toBe(running.id);
    expect(eventsOfType(MassIntroductionLiveEventType.ENDED)).toEqual([]);
  });

  it('frees the reader of the replaced session before arming it again', async () => {
    const first = await service.start(introducer, { resourceId: 5, readerId: 3 });
    readerPort.arm.mockImplementationOnce(async () => {
      // By the time the reader is armed again, the old session has released it.
      expect(readerPort.disarm).toHaveBeenCalledWith(expect.objectContaining({ readerId: 3, sessionId: first.id }));
      return { readerName: 'Entrance' };
    });

    const second = await service.start(introducer, { resourceId: 5, readerId: 3 });

    expect(second.reader?.state).toBe(MassIntroductionReaderState.ACTIVE);
    await expect(service.get(first.id, introducer.id)).rejects.toThrow(NotFoundException);
  });

  it('replaces an earlier session of the same introducer for the same target', async () => {
    const first = await service.start(introducer, { resourceId: 5 });
    const second = await service.start(introducer, { resourceId: 5 });

    await expect(scan(first, alice)).rejects.toBeInstanceOf(NotFoundException);
    await expect(scan(second, alice)).resolves.toBeDefined();
  });

  it.each([
    ['the same time as', 0],
    ['an older time than', -60_000],
    ['a newer time than', 60_000],
  ])('leaves the start visible last when it has %s the other one', async (_time, offsetMs) => {
    const { store } = service as unknown as { store: { create: (session: object) => Promise<unknown> } };
    const create = store.create.bind(store);
    let nowMs = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    // Session ids are random and must not matter, so one lucky pair proves nothing.
    for (let round = 0; round < 20; round++) {
      let release!: () => void;
      let arrived!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const reached = new Promise<void>((resolve) => (arrived = resolve));
      jest.spyOn(store, 'create').mockImplementationOnce(async (session) => {
        arrived();
        await held;
        return create(session);
      });

      nowMs = 1_800_000_000_000 + offsetMs;
      const slow = service.start(introducer, { resourceId: 5 });
      await reached;
      nowMs = 1_800_000_000_000;
      const fast = await service.start(introducer, { resourceId: 5 });
      release();
      const last = await slow;

      await expect(service.get(fast.id, introducer.id)).rejects.toBeInstanceOf(NotFoundException);
      const staying = await service.get(last.id, introducer.id);
      expect(staying).not.toHaveProperty('sequence'); // Internal to the store.
      await service.cancel(last.id, introducer.id);
    }
  });

  it('leaves one of many concurrent starts', async () => {
    const started = await Promise.all(Array.from({ length: 5 }, () => service.start(introducer, { resourceId: 5 })));

    const found = await Promise.allSettled(started.map(({ id }) => service.get(id, introducer.id)));
    expect(found.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(eventsOfType(MassIntroductionLiveEventType.ENDED)).toHaveLength(4);
  });

  it('ends the session when the introducer has lost the introducer role', async () => {
    const session = await service.start(introducer, { resourceId: 5 });
    resourceIntroducers.isIntroducer.mockResolvedValue(false);

    await expect(scan(session, alice)).rejects.toBeInstanceOf(ForbiddenException);

    expect(resourceIntroductions.grant).not.toHaveBeenCalled();
    expect(eventsOfType(MassIntroductionLiveEventType.ENDED)[0].reason).toBe(MassIntroductionEndReason.REVOKED);
  });

  it('ends the session when the introducer has lost the permission it was started with', async () => {
    resourceIntroducers.isIntroducer.mockResolvedValue(false);
    const session = await service.start(admin, { resourceId: 5 });
    await expect(scan(session, alice)).resolves.toBeDefined();
    permissions = new Set(['resources.read']);

    await expect(scan(session, bob)).rejects.toBeInstanceOf(ForbiddenException);

    expect(resourceIntroductions.grant).toHaveBeenCalledTimes(1);
    expect(eventsOfType(MassIntroductionLiveEventType.ENDED)[0].reason).toBe(MassIntroductionEndReason.REVOKED);
  });

  it('introduces somebody again who is due for retraining', async () => {
    retraining.getGroupRetrainingStatus.mockResolvedValue({ hasIntroduction: true, isDue: true });
    const session = await service.start(introducer, { resourceGroupId: 3 });
    await expect(scan(session, alice)).resolves.toMatchObject({ alreadyIntroduced: false });
    expect(groupIntroductions.grant).toHaveBeenCalledTimes(1);
    retraining.getGroupRetrainingStatus.mockResolvedValue({ hasIntroduction: true, isDue: false });
    await expect(scan(session, bob)).resolves.toMatchObject({ alreadyIntroduced: true });
    expect(groupIntroductions.grant).toHaveBeenCalledTimes(1);
  });

  it('introduces card holders only through the armed reader', async () => {
    const session = await service.start(introducer, { resourceId: 5, readerId: 3 });

    await expect(service.redeemCard(session.id, 4, alice)).rejects.toBeInstanceOf(NotFoundException);
    const { participant, participantCount } = await service.redeemCard(session.id, 3, alice);
    await scan(session, bob);

    expect(participant.method).toBe(MassIntroductionMethod.NFC);
    expect(participantCount).toBe(1);
    expect((await service.get(session.id, introducer.id)).participants.map((p) => p.username)).toEqual([
      'alice',
      'bob',
    ]);
  });

  it('keeps the QR code working after the reader detaches', async () => {
    const session = await service.start(introducer, { resourceId: 5, readerId: 3 });

    await service.detachReader(session.id, 3);

    expect((await service.get(session.id, introducer.id)).reader?.state).toBe(MassIntroductionReaderState.DETACHED);
    await expect(service.redeemCard(session.id, 3, alice)).rejects.toBeInstanceOf(NotFoundException);
    await expect(scan(session, alice)).resolves.toBeDefined();

    await service.cancel(session.id, introducer.id);
    expect(readerPort.disarm).not.toHaveBeenCalled();
  });

  describe('join codes', () => {
    const PERIOD_MS = 15_000;

    it('keeps the QR code fixed and changes the 6-digit code every 15 seconds', async () => {
      jest.useFakeTimers();
      const session = await service.start(introducer, { resourceId: 5 });
      const startedAt = Date.now();

      expect(session.code).toMatch(/^\d{6}$/);
      expect(new Date(session.codeRefreshAt).getTime() - startedAt).toBeLessThanOrEqual(PERIOD_MS);
      const later = await service.get(session.id, introducer.id);
      expect(later.publicId).toBe(session.publicId);

      // Still accepted one period later (typed just before it changed), no longer two periods later.
      await expect(service.redeem(session.publicId, session.code, alice, startedAt + PERIOD_MS)).resolves.toBeDefined();
      await expect(
        service.redeem(session.publicId, session.code, bob, startedAt + 2 * PERIOD_MS + 1000),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects wrong codes', async () => {
      const session = await service.start(introducer, { resourceId: 5 });
      const wrong = String((Number(session.code) + 1) % 1_000_000).padStart(6, '0');

      await expect(service.redeem(session.publicId, wrong, alice)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.redeem(session.publicId, '12345', alice)).rejects.toBeInstanceOf(BadRequestException);
      expect(resourceIntroductions.grant).not.toHaveBeenCalled();
    });

    it('limits wrong codes per participant, so one person cannot lock out the others', async () => {
      jest.useFakeTimers();
      const session = await service.start(introducer, { resourceId: 5 });
      const wrong = String((Number(session.code) + 1) % 1_000_000).padStart(6, '0');
      for (let i = 0; i < MassIntroductionService.MAX_WRONG_CODES_PER_MINUTE; i++) {
        await expect(service.redeem(session.publicId, wrong, alice)).rejects.toBeInstanceOf(BadRequestException);
      }

      await expect(service.redeem(session.publicId, session.code, alice)).rejects.toEqual(
        expect.objectContaining({ status: 429 }),
      );
      await expect(service.redeem(session.publicId, session.code, bob)).resolves.toBeDefined();

      jest.setSystemTime(Date.now() + 60_000);
      await expect(
        service.redeem(session.publicId, (await service.get(session.id, introducer.id)).code, alice),
      ).resolves.toBeDefined();
    });

    it('introduces each participant once, even for concurrent submissions', async () => {
      const session = await service.start(introducer, { resourceId: 5 });

      await Promise.all([scan(session, alice), scan(session, alice), scan(session, alice)]);

      expect(resourceIntroductions.grant).toHaveBeenCalledTimes(1);
    });

    it('reports a participant who already joined without checking the code again', async () => {
      const session = await service.start(introducer, { resourceId: 5 });
      await scan(session, alice);

      await expect(service.redeem(session.publicId, '000000', alice)).resolves.toEqual(
        expect.objectContaining({ alreadyIntroduced: false }),
      );
    });

    it('stops accepting codes when the session ends', async () => {
      const session = await service.start(introducer, { resourceId: 5 });

      await service.cancel(session.id, introducer.id);

      await expect(scan(session, alice)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('readers', () => {
    it('only arms readers linked to the target', async () => {
      await service.start(introducer, { resourceId: 5, readerId: 3 });
      expect(readerPort.arm).toHaveBeenCalledWith(expect.objectContaining({ readerId: 3, allowedResourceIds: [5] }));

      await service.start(introducer, { resourceGroupId: 3, readerId: 4 });
      expect(readerPort.arm).toHaveBeenLastCalledWith(
        expect.objectContaining({ readerId: 4, allowedResourceIds: [5, 6] }),
      );
    });
  });
});
