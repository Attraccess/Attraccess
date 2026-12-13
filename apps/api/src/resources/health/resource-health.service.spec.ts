import { registerResourceHealthServiceFixture } from './resource-health.service.resource-health-service.test-fixture';
import { NotFoundException } from '@nestjs/common';
import { ResourceHealthSource, ResourceHealthStatus, type ResourceHealthRecord } from '@attraccess/application-models';
import { ResourceHealthChangedEvent } from './events/resource-health-changed.event';
import { ResourceHealthReasonChangedEvent } from './events/resource-health-reason-changed.event';
import { fakeTransactionScope } from '../../database/fake-transaction-scope.test-fixture';

describe('ResourceHealthService', () => {
  const fixture = registerResourceHealthServiceFixture();

  describe('reportHealth', () => {
    it('creates a new healthy entry when none exists', async () => {
      const result = await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'ir-bridge',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });

      expect(result?.identifier).toBe('ir-bridge');
      expect(result?.status).toBe(ResourceHealthStatus.HEALTHY);
      expect(result?.reason).toBeNull();
      expect(fixture.records).toHaveLength(1);
    });

    it('keeps the plugin namespace to plugins: other sources cannot write plugin: identifiers', async () => {
      await expect(
        fixture.service.reportHealth({
          resourceId: 1,
          identifier: 'plugin:acme:lock-1-motor',
          status: ResourceHealthStatus.HEALTHY,
          source: ResourceHealthSource.PAYLOAD,
        }),
      ).resolves.toBeNull();
      await expect(
        fixture.service.reportHealth({
          resourceId: 1,
          identifier: 'door',
          status: ResourceHealthStatus.UNHEALTHY,
          source: ResourceHealthSource.PLUGIN,
        }),
      ).resolves.toBeNull();
      expect(fixture.records).toEqual([]);
    });

    it('normalises empty/undefined identifiers to empty string', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: undefined,
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      expect(fixture.records[0].identifier).toBe('');
    });

    it('trims identifier whitespace', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '  primary  ',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      expect(fixture.records[0].identifier).toBe('primary');
    });

    it('clears reason when transitioning to healthy', async () => {
      fixture.records.push({
        id: 1,
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'broken',
        source: ResourceHealthSource.MANUAL,
        lastReportedAt: new Date(),
      } as ResourceHealthRecord);

      const result = await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.HEALTHY,
        reason: 'whatever',
        source: ResourceHealthSource.MANUAL,
      });

      expect(result?.reason).toBeNull();
    });

    it('falls back to null reason when unhealthy with empty reason', async () => {
      const result = await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: '   ',
        source: ResourceHealthSource.MANUAL,
      });
      expect(result?.reason).toBeNull();
    });

    it('emits ResourceHealthChangedEvent only when status changes', async () => {
      const emitSpy = jest.spyOn(fixture.eventEmitter, 'emit');

      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      expect(emitSpy).toHaveBeenCalledWith(
        ResourceHealthChangedEvent.EVENT_NAME,
        expect.objectContaining({
          resourceId: 1,
          status: ResourceHealthStatus.HEALTHY,
          previousStatus: null,
        }),
      );

      emitSpy.mockClear();
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      expect(emitSpy).not.toHaveBeenCalled();
      expect(fixture.audit.record).toHaveBeenCalledTimes(1);

      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'ka-pow',
        source: ResourceHealthSource.MANUAL,
      });
      expect(emitSpy).toHaveBeenCalledWith(
        ResourceHealthChangedEvent.EVENT_NAME,
        expect.objectContaining({
          resourceId: 1,
          status: ResourceHealthStatus.UNHEALTHY,
          previousStatus: ResourceHealthStatus.HEALTHY,
          reason: 'ka-pow',
        }),
      );
      expect(fixture.audit.record).toHaveBeenLastCalledWith(
        expect.objectContaining({
          domain: 'resource',
          action: 'health.transition',
          actor: expect.objectContaining({ id: null }),
          subject: expect.objectContaining({ id: 1 }),
          details: expect.objectContaining({
            previousStatus: ResourceHealthStatus.HEALTHY,
            status: ResourceHealthStatus.UNHEALTHY,
          }),
        }),
      );
    });

    it('announces another reason of a fault once, and only then', async () => {
      const announced = jest.fn();
      fixture.eventEmitter.on(ResourceHealthReasonChangedEvent.EVENT_NAME, announced);
      for (const reason of ['No signal', 'No signal', 'Level low', 'Level low']) {
        await fixture.service.reportHealth({
          resourceId: 1,
          identifier: 'pump',
          status: ResourceHealthStatus.UNHEALTHY,
          reason,
          source: ResourceHealthSource.MANUAL,
        });
      }
      expect(announced.mock.calls).toEqual([[new ResourceHealthReasonChangedEvent(1)]]);
    });

    it('updates an existing record without creating duplicates', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: '',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'gone',
        source: ResourceHealthSource.HEARTBEAT,
      });
      expect(fixture.records).toHaveLength(1);
      expect(fixture.records[0].source).toBe(ResourceHealthSource.HEARTBEAT);
      expect(fixture.records[0].reason).toBe('gone');
    });

    it('keeps separate records per identifier', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'ir-bridge',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'Internal',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'fault',
        source: ResourceHealthSource.MANUAL,
      });
      expect(fixture.records).toHaveLength(2);
    });
  });

  describe('isResourceUnhealthy', () => {
    it('returns false when no entries exist', async () => {
      expect(await fixture.service.isResourceUnhealthy(1)).toBe(false);
    });

    it('returns true when at least one entry is unhealthy', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'a',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'b',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'bad',
        source: ResourceHealthSource.MANUAL,
      });
      expect(await fixture.service.isResourceUnhealthy(1)).toBe(true);
    });

    it('does not consider unhealthy entries from other resources', async () => {
      await fixture.service.reportHealth({
        resourceId: 2,
        identifier: '',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'bad',
        source: ResourceHealthSource.MANUAL,
      });
      expect(await fixture.service.isResourceUnhealthy(1)).toBe(false);
    });

    it('asks the store through the given transaction context', async () => {
      const context = fakeTransactionScope();
      fixture.store.hasUnhealthyEntry.mockResolvedValueOnce(true);
      expect(await fixture.service.isResourceUnhealthy(1, context)).toBe(true);
      expect(fixture.store.hasUnhealthyEntry).toHaveBeenCalledWith(1, context);
    });
  });

  describe('clearEntry', () => {
    it('throws NotFoundException when entry does not exist', async () => {
      await expect(fixture.service.clearEntry(1, 999)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('removes the entry and emits a healthy transition event when previously unhealthy', async () => {
      const emitSpy = jest.spyOn(fixture.eventEmitter, 'emit');
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'ir-bridge',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'gone',
        source: ResourceHealthSource.HEARTBEAT,
      });
      emitSpy.mockClear();

      const entryId = fixture.records[0].id;
      await fixture.service.clearEntry(1, entryId);

      expect(fixture.records).toHaveLength(0);
      expect(emitSpy).toHaveBeenCalledWith(
        ResourceHealthChangedEvent.EVENT_NAME,
        expect.objectContaining({
          resourceId: 1,
          identifier: 'ir-bridge',
          status: ResourceHealthStatus.HEALTHY,
          previousStatus: ResourceHealthStatus.UNHEALTHY,
        }),
      );
      expect(fixture.audit.record).toHaveBeenLastCalledWith(
        expect.objectContaining({
          domain: 'resource',
          action: 'health.transition',
          subject: expect.objectContaining({ id: 1 }),
        }),
      );
    });

    it('lets only one of two simultaneous removals clear the entry', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'ir-bridge',
        status: ResourceHealthStatus.UNHEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      fixture.audit.record.mockClear();
      const entryId = fixture.records[0].id;
      const results = await Promise.allSettled([
        fixture.service.clearEntry(1, entryId),
        fixture.service.clearEntry(1, entryId),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(results.find((result) => result.status === 'rejected')).toMatchObject({
        reason: expect.any(NotFoundException),
      });
      expect(fixture.audit.record).toHaveBeenCalledTimes(1);
    });

    it('does not emit a transition event when entry was already healthy', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'ir-bridge',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      const emitSpy = jest.spyOn(fixture.eventEmitter, 'emit');
      emitSpy.mockClear();

      const entryId = fixture.records[0].id;
      await fixture.service.clearEntry(1, entryId);

      expect(fixture.records).toHaveLength(0);
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('does not delete entries belonging to other resources', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'ir-bridge',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'broken',
        source: ResourceHealthSource.MANUAL,
      });
      const entryId = fixture.records[0].id;
      await expect(fixture.service.clearEntry(2, entryId)).rejects.toBeInstanceOf(NotFoundException);
      expect(fixture.records).toHaveLength(1);
    });
  });

  describe('getSummary', () => {
    it('throws NotFoundException when resource does not exist', async () => {
      await expect(fixture.service.getSummary(999)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('reports healthy when no entries exist', async () => {
      const summary = await fixture.service.getSummary(1);
      expect(summary.isHealthy).toBe(true);
      expect(summary.entries).toEqual([]);
      expect(summary.unhealthyEntries).toEqual([]);
    });

    it('separates healthy and unhealthy entries', async () => {
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'a',
        status: ResourceHealthStatus.HEALTHY,
        source: ResourceHealthSource.MANUAL,
      });
      await fixture.service.reportHealth({
        resourceId: 1,
        identifier: 'b',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'broken',
        source: ResourceHealthSource.PAYLOAD,
      });

      const summary = await fixture.service.getSummary(1);
      expect(summary.isHealthy).toBe(false);
      expect(summary.entries).toHaveLength(2);
      expect(summary.unhealthyEntries).toHaveLength(1);
      expect(summary.unhealthyEntries[0].reason).toBe('broken');
    });
  });
});
