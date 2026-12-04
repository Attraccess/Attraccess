import { EventEmitter2 } from '@nestjs/event-emitter';
import type { CronTimer } from '../../metrics/instrumentation/cron/cron.helper';
import { ResourceMaintenanceChangedEvent } from './events/resource-maintenance-changed.event';
import { ResourceMaintenanceStartedEvent } from './events/resource-maintenance-started.event';
import { MaintenanceStartWatcherService } from './maintenance-start-watcher.service';
import type { ResourceMaintenanceStore } from './maintenance-store.port';

describe('MaintenanceStartWatcherService', () => {
  const boot = new Date('2030-01-01T00:00:00Z');
  const minute = (n: number) => new Date(boot.getTime() + n * 60_000);
  let store: { resourceIdsStartedBetween: jest.Mock };
  let events: EventEmitter2;
  let emitted: Array<{ name: string; event: unknown }>;
  let watcher: MaintenanceStartWatcherService;

  beforeEach(() => {
    jest.useFakeTimers({ now: boot });
    store = { resourceIdsStartedBetween: jest.fn().mockResolvedValue([]) };
    events = new EventEmitter2({ wildcard: true });
    emitted = [];
    events.onAny((name, event) => emitted.push({ name: String(name), event }));
    const cronTimer = { time: (_name: string, fn: () => Promise<unknown>) => fn() } as unknown as CronTimer;
    watcher = new MaintenanceStartWatcherService(store as unknown as ResourceMaintenanceStore, events, cronTimer);
  });
  afterEach(() => jest.useRealTimers());

  it('raises one started event per run for the resources whose maintenance started since the last run', async () => {
    store.resourceIdsStartedBetween.mockResolvedValueOnce([3, 5]);

    await watcher.tick(minute(1));

    expect(store.resourceIdsStartedBetween).toHaveBeenCalledWith(boot, minute(1));
    expect(emitted).toEqual([
      { name: ResourceMaintenanceStartedEvent.EVENT_NAME, event: new ResourceMaintenanceStartedEvent([3, 5]) },
    ]);
  });

  it('continues from the previous run, so each start is reported once, and stays quiet without starts', async () => {
    store.resourceIdsStartedBetween.mockResolvedValueOnce([3]);
    await watcher.tick(minute(1));
    await watcher.tick(minute(2));

    expect(store.resourceIdsStartedBetween).toHaveBeenNthCalledWith(2, minute(1), minute(2));
    expect(emitted).toHaveLength(1);
  });

  it('fires no flow, plugin or schedule trigger: it never raises the maintenance changed event', async () => {
    store.resourceIdsStartedBetween.mockResolvedValueOnce([3]);

    await watcher.tick(minute(1));

    expect(emitted.map((entry) => entry.name)).not.toContain(ResourceMaintenanceChangedEvent.EVENT_NAME);
  });

  it('keeps the window when the read fails, so the next run covers it', async () => {
    store.resourceIdsStartedBetween.mockRejectedValueOnce(new Error('db down'));
    jest.setSystemTime(minute(1));
    await watcher.run();

    jest.setSystemTime(minute(2));
    await watcher.run();

    expect(store.resourceIdsStartedBetween).toHaveBeenNthCalledWith(2, boot, minute(2));
  });

  it('skips a run while the previous one is still reading', async () => {
    let finishRead: (ids: number[]) => void = () => undefined;
    store.resourceIdsStartedBetween.mockReturnValueOnce(
      new Promise<number[]>((resolve) => {
        finishRead = resolve;
      }),
    );
    jest.setSystemTime(minute(1));
    const first = watcher.run();

    await watcher.run();
    expect(store.resourceIdsStartedBetween).toHaveBeenCalledTimes(1);

    finishRead([3]);
    await first;
    expect(store.resourceIdsStartedBetween).toHaveBeenCalledTimes(1);
    expect(emitted).toHaveLength(1);
  });
});
