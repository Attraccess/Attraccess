import { Test } from '@nestjs/testing';
import { MessagingService } from '../../../../messaging/messaging.service';
import { ResourceGroupsIntroducersService } from '../../../../resources/groups/introducers/resourceGroups.introducers.service';
import { ResourceGroupsIntroductionsService } from '../../../../resources/groups/introductions/resourceGroups.introductions.service';
import { ResourceGroupsService } from '../../../../resources/groups/resourceGroups.service';
import { ResourceIntroducersService } from '../../../../resources/introducers/resourceIntroducers.service';
import { ResourceIntroductionsService } from '../../../../resources/introductions/resouceIntroductions.service';
import { MASS_INTRODUCTION_TARGET_STORE } from '../../../../resources/mass-introductions/mass-introduction-target-store.port';
import { ResourceRetrainingService } from '../../../../resources/retraining/resourceRetraining.service';
import { ReaderTimeZoneService } from '../../reader-time-zone.service';
import { ReaderIntroductionsService } from './reader-introductions.service';

describe('ReaderIntroductionsService', () => {
  let service: ReaderIntroductionsService;
  const messaging = { introductionReceivers: jest.fn(), lastIntroductionRequestAt: jest.fn() };
  const resourceIntroducers = { isIntroducer: jest.fn() };
  const groupIntroducers = { isIntroducer: jest.fn() };
  const resourceIntroductions = { grant: jest.fn() };
  const groupIntroductions = { grant: jest.fn() };
  const retraining = {
    hasCurrentResourceIntroduction: jest.fn().mockResolvedValue(false),
    getResourceRetrainingStatus: jest.fn(),
    getGroupRetrainingStatus: jest.fn(),
  };
  const user = (...permissions: string[]) => ({ id: 7, effectivePermissions: new Set(permissions) });
  const introducers = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ userId: 20 + index, displayName: `Person ${index + 1}` }));

  beforeEach(async () => {
    jest.resetAllMocks();
    messaging.introductionReceivers.mockResolvedValue(introducers(2));
    messaging.lastIntroductionRequestAt.mockResolvedValue(null);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReaderIntroductionsService,
        { provide: MessagingService, useValue: messaging },
        { provide: ResourceIntroducersService, useValue: resourceIntroducers },
        { provide: ResourceGroupsIntroducersService, useValue: groupIntroducers },
        {
          provide: ResourceGroupsService,
          useValue: {
            getGroupsOfResource: async () => [
              { id: 3, name: 'Holzwerkstatt' },
              { id: 4, name: 'Metall' },
            ],
          },
        },
        { provide: ResourceIntroductionsService, useValue: resourceIntroductions },
        { provide: ResourceGroupsIntroductionsService, useValue: groupIntroductions },
        { provide: ResourceRetrainingService, useValue: retraining },
        {
          provide: MASS_INTRODUCTION_TARGET_STORE,
          useValue: { resourceIdsOfGroup: async (id: number) => (id === 3 ? [1, 2, 5] : [5]) },
        },
        { provide: ReaderTimeZoneService, useValue: { readerUtcOffsetMinutes: () => 60 } },
      ],
    }).compile();
    service = moduleRef.get(ReaderIntroductionsService);
  });

  describe('asking', () => {
    it('names who the request goes to, with the real number', async () => {
      messaging.introductionReceivers.mockResolvedValue(introducers(11));
      const info = await service.requestInfo(1, user('resources.read'), 5, true);
      expect(info).toMatchObject({ state: 'allowed', receiverCount: 11 });
      expect(info.receivers).toHaveLength(8);
      expect(info.requestedAt).toBeUndefined();
    });

    it('tells when the person asked before, so the reader knows after a new sign-in', async () => {
      messaging.lastIntroductionRequestAt.mockResolvedValue(new Date('2026-01-01T13:32:00Z'));
      await expect(service.requestInfo(1, user('resources.read'), 5, true)).resolves.toMatchObject({
        requestedAt: '2026-01-01T13:32:00.000Z',
        requestedAtUtcOffsetMinutes: 60,
      });
      expect(messaging.lastIntroductionRequestAt).toHaveBeenCalledWith(5, 7, [20, 21]);
    });

    it('offers nothing without introducers, or to somebody the server denies the machine', async () => {
      messaging.introductionReceivers.mockResolvedValue([]);
      await expect(service.requestInfo(1, user('resources.read'), 5, true)).resolves.toEqual({ state: 'nobody' });
      await expect(service.requestInfo(1, user('resources.read'), 5, false)).resolves.toEqual({ state: 'denied' });
      await expect(service.requestInfo(1, user(), 5, true)).resolves.toEqual({ state: 'denied' });
    });
  });

  describe('introducing', () => {
    it('lists only the groups the introducer may introduce to as a whole', async () => {
      resourceIntroducers.isIntroducer.mockResolvedValue(true);
      groupIntroducers.isIntroducer.mockImplementation(async ({ groupId }) => groupId === 3);
      await expect(service.managementInfo(user(), 5)).resolves.toEqual({
        groups: [{ id: 3, name: 'Holzwerkstatt', resourceCount: 3 }],
      });
    });

    it('looks up a group shared by several machines once', async () => {
      resourceIntroducers.isIntroducer.mockResolvedValue(true);
      groupIntroducers.isIntroducer.mockResolvedValue(true);
      const known = new Map();
      const offers = await Promise.all([5, 6].map((id) => service.managementInfo(user(), id, known)));
      expect(offers[0]).toEqual(offers[1]);
      expect(groupIntroducers.isIntroducer).toHaveBeenCalledTimes(2);
    });

    it('is not offered to anybody else, and everywhere to who manages access', async () => {
      resourceIntroducers.isIntroducer.mockResolvedValue(false);
      await expect(service.managementInfo(user('resources.read'), 5)).resolves.toBeNull();
      const managed = await service.managementInfo(user('resources.access.manage'), 5);
      expect(managed?.groups.map(({ id }) => id)).toEqual([3, 4]);
    });

    it('treats somebody due for retraining as not introduced', async () => {
      retraining.getResourceRetrainingStatus.mockResolvedValue({ hasIntroduction: true, isDue: true });
      retraining.hasCurrentResourceIntroduction.mockResolvedValue(false);
      await expect(service.isIntroduced(8, { resourceId: 5 })).resolves.toBe(false);
      // Due is only the introduction to a group; the own one is enough.
      retraining.hasCurrentResourceIntroduction.mockResolvedValue(true);
      await expect(service.isIntroduced(8, { resourceId: 5 })).resolves.toBe(true);
      retraining.getGroupRetrainingStatus.mockResolvedValue({ hasIntroduction: true, isDue: false });
      await expect(service.isIntroduced(8, { resourceId: 5, groupId: 3 })).resolves.toBe(true);
    });

    it('grants like the web, to the machine or the group', async () => {
      const options = { performedByUserId: 7, authenticationMethod: 'session' };
      await service.grant(7, 8, { resourceId: 5 });
      expect(resourceIntroductions.grant).toHaveBeenCalledWith(5, 8, undefined, options);
      expect(groupIntroductions.grant).not.toHaveBeenCalled();
      await service.grant(7, 8, { resourceId: 5, groupId: 3 });
      expect(groupIntroductions.grant).toHaveBeenCalledWith(3, 8, undefined, options);
      expect(resourceIntroductions.grant).toHaveBeenCalledTimes(1);
    });
  });
});
