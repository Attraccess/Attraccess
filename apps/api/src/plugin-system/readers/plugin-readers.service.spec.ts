import { ResourceType, type NewPluginReader, type PluginReaderRecord } from '@attraccess/application-models';
import type { PluginReaderCapabilities } from '@attraccess/plugins-backend-sdk';
import { ResourceDataChangedEvent } from '../../resources/events/resource-data-changed.event';
import { PluginReadersService } from './plugin-readers.service';

const DOOR = { id: 3, name: 'Door', type: ResourceType.Door, separateUnlockAndUnlatch: null, accessOnly: true };
const CAPABILITIES = { resourceTypes: ['door'], actions: ['open'] } as PluginReaderCapabilities;
const READER = { name: 'Side entrance', capabilities: CAPABILITIES };

/** Plugin readers in memory; every store write is a jest mock, so a test sees which writes happened. */
function createStore() {
  const rows: PluginReaderRecord[] = [];
  const copy = (row: PluginReaderRecord): PluginReaderRecord => ({
    ...row,
    capabilities: { resourceTypes: [...row.capabilities.resourceTypes], actions: [...row.capabilities.actions] },
  });
  const find = (pluginId: string, deviceId: string) =>
    rows.find((row) => row.pluginId === pluginId && row.deviceId === deviceId) ?? null;
  return {
    rows,
    find: jest.fn(async (pluginId: string, deviceId: string) => {
      const row = find(pluginId, deviceId);
      return row ? copy(row) : null;
    }),
    list: jest.fn(async (pluginId: string) => rows.filter((row) => row.pluginId === pluginId).map(copy)),
    count: jest.fn(async (pluginId: string) => rows.filter((row) => row.pluginId === pluginId).length),
    create: jest.fn(async (reader: NewPluginReader) => {
      const row = copy({
        ...reader,
        id: rows.length + 1,
        resourceId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      rows.push(row);
      return copy(row);
    }),
    update: jest.fn(async (id: number, changes: Partial<PluginReaderRecord>) => {
      const row = rows.find((entry) => entry.id === id) as PluginReaderRecord;
      Object.assign(row, changes, { updatedAt: new Date() });
      return copy(row);
    }),
    delete: jest.fn(async (pluginId: string, deviceId: string) => {
      const row = find(pluginId, deviceId);
      if (row) rows.splice(rows.indexOf(row), 1);
    }),
    deleteAllOfPlugin: jest.fn(async (pluginId: string) => {
      for (const row of rows.filter((entry) => entry.pluginId === pluginId)) rows.splice(rows.indexOf(row), 1);
    }),
    findResource: jest.fn(async (id: number) => (id === DOOR.id ? DOOR : null)),
    listResources: jest.fn(async () => [DOOR]),
    findCardOwner: jest.fn(async (id: number) => ({ id, username: 'u', displayName: 'u', isDisabled: false })),
    isActiveCardOf: jest.fn(async () => true),
  };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('PluginReadersService', () => {
  let store: ReturnType<typeof createStore>;
  let emit: jest.Mock;
  let denied: jest.Mock;
  let openDoor: jest.Mock;
  let expired: boolean;
  let service: PluginReadersService;

  beforeEach(() => {
    store = createStore();
    emit = jest.fn();
    denied = jest.fn(async () => undefined);
    openDoor = jest.fn(async () => undefined);
    expired = false;
    service = new PluginReadersService(
      store as never,
      { get: () => ({ openDoor }) } as never,
      { record: async () => undefined } as never,
      {
        consume: () => ({ pluginId: 'acme', device: 'd', cardId: 1, userId: 4, issuedAt: 0 }),
        isExpired: () => expired,
      } as never,
      { denied } as never,
      { emit } as never,
    );
  });

  const changes = () => emit.mock.calls.filter(([name]) => name === ResourceDataChangedEvent.EVENT_NAME).length;

  describe('announcing changes', () => {
    it('announces a write that changed a stored reader and nothing for one that did not', async () => {
      await service.register('acme', 'd', READER);
      await settled();
      expect(changes()).toBe(1);

      // A plugin registers its readers again on every start.
      await service.register('acme', 'd', { name: READER.name, capabilities: { ...CAPABILITIES } });
      await service.update('acme', 'd', { name: READER.name });
      await service.unassignResource('acme', 'd');
      await service.remove('acme', 'missing');
      await settled();
      expect(store.update).not.toHaveBeenCalled();
      expect(store.delete).not.toHaveBeenCalled();
      expect(changes()).toBe(1);

      await service.register('acme', 'd', { ...READER, name: 'Renamed' });
      await service.assignResource('acme', 'd', DOOR.id);
      await service.assignResource('acme', 'd', DOOR.id);
      await settled();
      expect(store.update).toHaveBeenCalledTimes(2);
      expect(changes()).toBe(3);

      await service.unassignResource('acme', 'd');
      await service.remove('acme', 'd');
      await service.deleteAllForPlugin('acme');
      await settled();
      expect(store.deleteAllOfPlugin).not.toHaveBeenCalled();
      expect(changes()).toBe(5);
    });

    it('still unassigns a resource the unchanged capabilities no longer allow', async () => {
      await service.register('acme', 'd', READER);
      await service.assignResource('acme', 'd', DOOR.id);
      store.findResource.mockResolvedValueOnce(null);

      await expect(service.register('acme', 'd', READER)).resolves.toMatchObject({ resourceId: null });
      await settled();
      expect(store.update).toHaveBeenLastCalledWith(1, { resourceId: null });
      expect(changes()).toBe(3);
    });

    it('announces nothing for a write that failed', async () => {
      await expect(service.update('acme', 'missing', { name: 'x' })).rejects.toMatchObject({
        code: 'READER_NOT_FOUND',
      });
      await settled();
      expect(changes()).toBe(0);
    });
  });

  describe('counting', () => {
    it('never rejects counting an unknown card when the reader lookup fails', async () => {
      store.find.mockRejectedValueOnce(new Error('database away'));

      await expect(service.countUnknownCard('acme', 'd')).resolves.toBeUndefined();
      expect(denied).not.toHaveBeenCalled();
    });

    it('counts an unknown card on a reader with a resource', async () => {
      await service.register('acme', 'd', READER);
      await service.assignResource('acme', 'd', DOOR.id);

      await service.countUnknownCard('acme', 'd');

      expect(denied).toHaveBeenCalledWith(
        { resourceId: DOOR.id, userId: null, origin: 'plugin_reader' },
        'unknown_card',
      );
    });

    it('does not count a tap refused as BUSY, but counts an expired authentication', async () => {
      await service.register('acme', 'd', READER);
      await service.assignResource('acme', 'd', DOOR.id);
      let release!: () => void;
      openDoor.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));

      const first = service.tap('acme', 'd', 'first');
      while (!release) await settled();
      await expect(service.tap('acme', 'd', 'second')).resolves.toEqual({ ok: false, reason: 'BUSY' });
      release();
      await expect(first).resolves.toMatchObject({ ok: true });
      expect(denied).not.toHaveBeenCalled();

      expired = true;
      await expect(service.tap('acme', 'd', 'third')).resolves.toEqual({ ok: false, reason: 'AUTHENTICATION_EXPIRED' });
      expect(denied).toHaveBeenCalledTimes(1);
      expect(denied).toHaveBeenCalledWith({ resourceId: DOOR.id, userId: 4, origin: 'plugin_reader' }, 'other');
    });
  });
});
