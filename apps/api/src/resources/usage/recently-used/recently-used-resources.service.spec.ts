import {
  ResourceType,
  ResourceUsageAction,
  SupervisionMode,
  type ResourceRecord,
} from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import type { ListResourcesQuery, ResourceStore } from '../../resource-store.port';
import type { ResourceMaintenanceService } from '../../maintenances/maintenance.service';
import type { UsageAccessCache } from '../authorization/usage-access-cache';
import { InMemoryUsageSessionStore } from '../sessions/fixtures/in-memory-store.test-fixture';
import { RecentlyUsedResourcesService } from './recently-used-resources.service';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute));

const record = (id: number, fields: Partial<ResourceRecord> = {}) =>
  ({
    id,
    name: `Resource ${id}`,
    type: ResourceType.Machine,
    supervisionMode: SupervisionMode.INTRODUCTION_REQUIRED,
    maxParallelSessions: 1,
    ...fields,
  }) as unknown as ResourceRecord;

describe('RecentlyUsedResourcesService', () => {
  let sessions: InMemoryUsageSessionStore;
  let records: Map<number, ResourceRecord>;
  let permitted: Set<number>;
  let controllable: Set<number>;
  let maintained: Set<number>;
  let listVisibility: 'authenticated' | 'permitted-only';
  let service: RecentlyUsedResourcesService;
  let resourceQueries: ListResourcesQuery[];
  let nextId = 1;

  const manager = { id: 1, effectivePermissions: new Set(['resources.update']) } as unknown as AuthenticatedUser;
  const reader = { id: 1, effectivePermissions: new Set(['resources.read']) } as unknown as AuthenticatedUser;
  const narrowed = { id: 1, effectivePermissions: new Set<string>() } as unknown as AuthenticatedUser;

  const used = (resourceId: number, minute: number, fields: Record<string, unknown> = {}) =>
    sessions.addSession({
      id: nextId++,
      resourceId,
      userId: 1,
      startTime: at(minute),
      endTime: at(minute + 1),
      ...fields,
    });

  beforeEach(() => {
    nextId = 1;
    sessions = new InMemoryUsageSessionStore();
    records = new Map();
    permitted = new Set();
    controllable = new Set();
    maintained = new Set();
    listVisibility = 'authenticated';
    resourceQueries = [];
    for (let id = 1; id <= 12; id++) records.set(id, record(id));

    const resourceStore = {
      list: async (query: ListResourcesQuery) => {
        resourceQueries.push(query);
        return { data: (query.ids ?? []).flatMap((id) => records.get(id) ?? []), total: 0 };
      },
      permittedIds: async (_userId: number, ids: number[]) => ids.filter((id) => permitted.has(id)),
    } as unknown as ResourceStore;
    const visibility = new ResourceListVisibilityService(
      { getResourceListVisibility: async () => listVisibility } as never,
      resourceStore,
    );
    service = new RecentlyUsedResourcesService(
      sessions,
      resourceStore,
      visibility,
      { canControllResource: async (id: number) => controllable.has(id) } as unknown as UsageAccessCache,
      { getActiveMaintenanceResourceIds: async () => maintained } as unknown as ResourceMaintenanceService,
    );
  });

  it('lists each resource once, newest use first, counting door actions but not other users, supervised or pending rows', async () => {
    records.set(3, record(3, { type: ResourceType.Door }));
    used(1, 1);
    used(2, 5);
    used(1, 9);
    used(3, 7, { usageAction: ResourceUsageAction.DoorUnlock });
    used(4, 20, { userId: 2 });
    used(5, 21, { userId: 2, supervisorUserId: 1 });
    used(6, 22, { lifecyclePending: true, isFinalized: false });

    const list = await service.list(manager, 7);

    expect(list.map((entry) => [entry.resource.id, entry.lastUsedAt])).toEqual([
      [1, at(9)],
      [3, at(7)],
      [2, at(5)],
    ]);
  });

  it('counts a running own session as the newest use', async () => {
    used(1, 1);
    used(2, 5, { endTime: null });

    const [first] = await service.list(manager, 7);

    expect(first).toMatchObject({ lastUsedAt: at(5), inUseByMe: true, canStart: false });
    expect(first.resource.id).toBe(2);
  });

  it('honours the limit', async () => {
    for (let id = 1; id <= 5; id++) used(id, id);

    expect((await service.list(manager, 2)).map((entry) => entry.resource.id)).toEqual([5, 4]);
  });

  it('loads the resources as the list does, without sessions or introductions', async () => {
    for (let id = 1; id <= 4; id++) used(id, id);

    await service.list(manager, 2);

    // No `returnUsingUser` and no other join: the records carry their groups only.
    expect(resourceQueries).toEqual([{ ids: [4, 3, 2, 1], page: 1, limit: 4 }]);
  });

  it('fills the place of a deleted resource from older history, also below the first page', async () => {
    for (let id = 1; id <= 12; id++) used(id, id);
    records.delete(12);

    expect((await service.list(manager, 2)).map((entry) => entry.resource.id)).toEqual([11, 10]);
    records.delete(11);
    expect((await service.list(manager, 3)).map((entry) => entry.resource.id)).toEqual([10, 9, 8]);
    for (let id = 3; id <= 10; id++) records.delete(id);
    expect((await service.list(manager, 2)).map((entry) => entry.resource.id)).toEqual([2, 1]);
  });

  it('lists a resource once when a use moves it up between two reads of the history', async () => {
    for (let id = 1; id <= 12; id++) used(id, id);
    listVisibility = 'permitted-only';
    permitted = new Set([12, 3, 2]);
    const read = sessions.findRecentlyUsedResourceIds.bind(sessions);
    let reads = 0;
    sessions.findRecentlyUsedResourceIds = async (...args) => {
      const page = await read(...args);
      // Resource 1 is used again after the first read: 3 slides from the first page onto the second.
      if (reads++ === 0) used(1, 40);
      return page;
    };

    expect((await service.list(narrowed, 3)).map((entry) => entry.resource.id)).toEqual([12, 3, 2]);
  });

  it('leaves out resources a narrowed user may not see and refills the list from older history', async () => {
    for (let id = 1; id <= 12; id++) used(id, id);
    listVisibility = 'permitted-only';
    // The user lost the introduction to the 8 newest machines; 4 to 1 are left to see.
    permitted = new Set([1, 2, 3, 4]);

    const list = await service.list(reader, 3);

    expect(list.map((entry) => entry.resource.id)).toEqual([4, 3, 2]);
    expect((await service.list(narrowed, 7)).map((entry) => entry.resource.id)).toEqual([4, 3, 2, 1]);
  });

  it('shows a manager every resource, and leaves out deleted ones', async () => {
    for (let id = 1; id <= 4; id++) used(id, id);
    listVisibility = 'permitted-only';
    records.delete(4);

    expect((await service.list(manager, 7)).map((entry) => entry.resource.id)).toEqual([3, 2, 1]);
  });

  describe('canStart', () => {
    const canStartOf = async (id: number, user = manager) =>
      (await service.list(user, 7)).find((entry) => entry.resource.id === id)?.canStart;

    beforeEach(() => {
      used(1, 1);
      controllable = new Set([1]);
    });

    it('is true for an introduced machine', async () => {
      expect(await canStartOf(1, reader)).toBe(true);
    });

    it('is false when the user is not introduced', async () => {
      controllable = new Set();
      expect(await canStartOf(1, reader)).toBe(false);
    });

    it('is true for a holder of resources.update, whom the access check lets through', async () => {
      expect(await canStartOf(1, manager)).toBe(true);
    });

    it('is false when supervision is required', async () => {
      records.set(1, record(1, { supervisionMode: SupervisionMode.SUPERVISION_REQUIRED }));
      expect(await canStartOf(1)).toBe(false);
    });

    it('is false under active maintenance', async () => {
      maintained = new Set([1]);
      expect(await canStartOf(1)).toBe(false);
    });

    it('is false while the user has a running session of their own', async () => {
      used(1, 5, { endTime: null });
      expect(await canStartOf(1)).toBe(false);
    });

    it('is false for a machine another user is running when no slot is free, and true when one is', async () => {
      used(1, 5, { userId: 2, endTime: null });
      expect(await canStartOf(1)).toBe(false);

      records.set(1, record(1, { maxParallelSessions: 2 }));
      expect(await canStartOf(1)).toBe(true);
    });

    it('is false for a door', async () => {
      records.set(1, record(1, { type: ResourceType.Door }));
      expect(await canStartOf(1)).toBe(false);
    });
  });
});
