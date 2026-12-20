import { RabbitmqStatsService } from './service';
import { memoryStorage } from '../settings/storage.test-fixture';

describe('RabbitmqStatsService', () => {
  const config = { id: 1 };
  const getMqttServerConfig = jest.fn();
  const request = jest.fn();
  const service = new RabbitmqStatsService(
    { getMqttServerConfig, storage: memoryStorage().storage } as never,
    { request } as never,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    getMqttServerConfig.mockResolvedValue(config);
  });

  it('maps overview, nodes and queues', async () => {
    request.mockImplementation(async (_c, _m, path: string) => {
      if (path === '/overview')
        return {
          rabbitmq_version: '3.13.0',
          erlang_version: '26.2',
          cluster_name: 'rabbit@host',
          object_totals: { connections: 2, channels: 1, queues: 3, consumers: 4 },
          queue_totals: { messages_ready: 5, messages_unacknowledged: 6 },
          message_stats: { publish_details: { rate: 1.2 }, deliver_get_details: { rate: 3.4 } },
        };
      if (path.startsWith('/nodes?'))
        return [
          { name: 'b', running: true, mem_used: 1, mem_limit: 2, mem_alarm: false, uptime: 1000 },
          { name: 'a', disk_free_alarm: true },
        ];
      return [
        { vhost: '/', name: 'z', type: 'classic', messages_ready: 1 },
        { vhost: '/', name: 'a', state: 'running', consumers: 2 },
      ];
    });
    const stats = await service.getStats(1);
    expect(stats.overview).toMatchObject({
      rabbitmqVersion: '3.13.0',
      connections: 2,
      messagesReady: 5,
      publishRate: 1.2,
      deliverRate: 3.4,
    });
    expect(stats.nodes.map((n) => n.name)).toEqual(['a', 'b']);
    expect(stats.nodes[0]).toMatchObject({ diskFreeAlarm: true, running: null, memUsed: null });
    expect(stats.queues.map((q) => q.name)).toEqual(['a', 'z']);
    expect(stats.totalQueues).toBe(2);
  });

  it('asks for exactly the node columns the mapper reads', async () => {
    const full = {
      name: 'n',
      running: true,
      mem_used: 1,
      mem_limit: 2,
      mem_alarm: false,
      disk_free: 3,
      disk_free_limit: 4,
      disk_free_alarm: true,
      fd_used: 5,
      fd_total: 6,
      sockets_used: 7,
      sockets_total: 8,
      uptime: 9,
      // Not read by the mapper, so not requested.
      mem_used_details: { rate: 1 },
      partitions: [],
    };
    let columns: string[] = [];
    request.mockImplementation(async (_c, _m, path: string) => {
      if (!path.startsWith('/nodes?')) return [];
      columns = new URLSearchParams(path.split('?')[1]).get('columns')?.split(',') ?? [];
      return [full];
    });
    const fromFull = (await service.getStats(1)).nodes[0];
    request.mockImplementation(async (_c, _m, path: string) =>
      path.startsWith('/nodes?')
        ? [Object.fromEntries(columns.map((column) => [column, full[column as keyof typeof full]]))]
        : [],
    );
    expect((await service.getStats(1)).nodes[0]).toEqual(fromFull);
    expect(Object.values(fromFull).every((value) => value !== null)).toBe(true);
    expect(columns).not.toContain('mem_used_details');
  });

  it('survives an empty / old-version overview', async () => {
    request.mockResolvedValue({});
    const stats = await service.getStats(1);
    expect(stats.overview.rabbitmqVersion).toBeNull();
    expect(stats.overview.publishRate).toBeNull();
    expect(stats.nodes).toEqual([]);
    expect(stats.queues).toEqual([]);
  });

  it('answers 404 for an unknown server', async () => {
    getMqttServerConfig.mockResolvedValue(null);
    await expect(service.getStats(2)).rejects.toMatchObject({ status: 404 });
  });
});
