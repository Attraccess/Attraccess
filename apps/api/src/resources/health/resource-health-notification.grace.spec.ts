import { Logger } from '@nestjs/common';
import { ResourceHealthStatus } from '@attraccess/application-models';
import { ResourceHealthNotificationListener } from './resource-health-notification.listener';
import { ResourceHealthChangedEvent } from './events/resource-health-changed.event';
import type {
  NotificationDispatchRequest,
  NotificationDispatchService,
} from '../../notifications/notification-dispatch.service';
import type { RbacService } from '../../users-and-auth/rbac/rbac.service';

const { HEALTHY, UNHEALTHY } = ResourceHealthStatus;
const admin = { id: 1, email: 'admin@example.test', locale: 'en' };
const down = (identifier = 'printer', reason = 'Offline') =>
  new ResourceHealthChangedEvent(3, identifier, UNHEALTHY, reason, HEALTHY);
const up = (identifier = 'printer') => new ResourceHealthChangedEvent(3, identifier, HEALTHY, null, UNHEALTHY);
const entry = (identifier = 'printer', status = UNHEALTHY, reason = 'Offline') => ({ identifier, status, reason });
const resource = (grace = 60, name = 'Printer') => ({
  id: 3,
  name,
  groupIds: [],
  healthNotificationGracePeriodSeconds: grace,
});

describe('Resource health notification grace period', () => {
  const store = {
    findResource: jest.fn(),
    findUsersByIds: jest.fn(),
    findIntroducerUsers: jest.fn(),
  };
  const health = { listForResource: jest.fn() };
  const dispatch = jest.fn<Promise<void>, [NotificationDispatchRequest]>();
  const rbac = { getUserIdsWithPermission: jest.fn() };
  let listener: ResourceHealthNotificationListener;

  const sent = () =>
    dispatch.mock.calls.map(([message]) => {
      const render = (text: NotificationDispatchRequest['title']) =>
        typeof text === 'function' ? text(admin as never) : text;
      return `${render(message.title)} | ${render(message.body)}`;
    });
  const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1000);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    store.findResource.mockResolvedValue(resource());
    store.findUsersByIds.mockResolvedValue([admin]);
    store.findIntroducerUsers.mockResolvedValue([]);
    health.listForResource.mockResolvedValue([entry()]);
    rbac.getUserIdsWithPermission.mockResolvedValue([1]);
    listener = new ResourceHealthNotificationListener(
      store,
      health as never,
      { dispatch } as unknown as NotificationDispatchService,
      rbac as unknown as RbacService,
    );
  });
  afterEach(() => {
    listener.onModuleDestroy();
    jest.useRealTimers();
  });

  it('notifies a problem immediately without a grace period', async () => {
    store.findResource.mockResolvedValue(resource(0));

    await listener.handleHealthChanged(down());

    expect(sent()).toEqual(['Resource degraded: Printer | Offline']);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('notifies once after the grace period, with the reason and name of that moment', async () => {
    await listener.handleHealthChanged(down());
    store.findResource.mockResolvedValue(resource(60, 'A1 mini'));
    health.listForResource.mockResolvedValue([entry('printer', UNHEALTHY, 'Still offline')]);

    await wait(59);
    expect(dispatch).not.toHaveBeenCalled();
    await wait(1);
    await wait(600);

    expect(sent()).toEqual(['Resource degraded: A1 mini | Still offline']);
  });

  it('sends nothing when the problem is over within the grace period', async () => {
    await listener.handleHealthChanged(down());
    await wait(10);
    await listener.handleHealthChanged(up());

    expect(jest.getTimerCount()).toBe(0);
    await wait(600);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('notifies a recovery immediately once the problem was notified', async () => {
    await listener.handleHealthChanged(down());
    await wait(60);
    await listener.handleHealthChanged(up());

    expect(sent()).toEqual([
      'Resource degraded: Printer | Offline',
      expect.stringContaining('Resource recovered: Printer'),
    ]);
  });

  it('notifies a recovery immediately when nothing is waiting', async () => {
    await listener.handleHealthChanged(up());

    expect(sent()).toEqual([expect.stringContaining('Resource recovered: Printer')]);
  });

  it.each([
    ['is healthy again', () => health.listForResource.mockResolvedValue([entry('printer', HEALTHY)])],
    ['has no entry anymore', () => health.listForResource.mockResolvedValue([])],
    ['was deleted', () => store.findResource.mockResolvedValue(null)],
  ])('sends nothing when the resource %s as the grace period ends', async (_name, change) => {
    await listener.handleHealthChanged(down());
    change();

    await wait(60);

    expect(health.listForResource).toHaveBeenCalledWith(3);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('sends nothing for a recovery that is stored but not yet reported as the grace period ends', async () => {
    await listener.handleHealthChanged(down());
    health.listForResource.mockResolvedValue([entry('printer', HEALTHY)]);
    await wait(60);
    // The recovery is audited before it is reported.
    await wait(5);

    await listener.handleHealthChanged(up());

    expect(dispatch).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not wait forever for the report of that recovery', async () => {
    await listener.handleHealthChanged(down());
    health.listForResource.mockResolvedValue([entry('printer', HEALTHY)]);
    await wait(70);

    // Another API instance handled that recovery; a later one here is notified as usual.
    await listener.handleHealthChanged(up());

    expect(sent()).toEqual([expect.stringContaining('Resource recovered: Printer')]);
  });

  it('sends a recovery only after the problem that is still going out', async () => {
    let finishProblem: () => void = () => undefined;
    dispatch.mockImplementationOnce(() => new Promise<void>((resolve) => (finishProblem = resolve)));
    await listener.handleHealthChanged(down());
    await wait(60);

    const recovery = listener.handleHealthChanged(up());
    await wait(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    finishProblem();
    await recovery;

    expect(sent()).toEqual([
      'Resource degraded: Printer | Offline',
      expect.stringContaining('Resource recovered: Printer'),
    ]);
  });

  it('sends nothing for a recovery that arrives while the entry is being checked', async () => {
    await listener.handleHealthChanged(down());
    let finishCheck: (entries: unknown[]) => void = () => undefined;
    health.listForResource.mockReturnValue(new Promise((resolve) => (finishCheck = resolve)));
    await wait(60);

    const recovery = listener.handleHealthChanged(up());
    finishCheck([entry('printer', HEALTHY)]);
    await recovery;

    expect(dispatch).not.toHaveBeenCalled();
  });

  it('times every source of a resource on its own', async () => {
    health.listForResource.mockResolvedValue([entry('printer'), entry('camera')]);
    await listener.handleHealthChanged(down('printer', 'Offline'));
    await wait(30);
    await listener.handleHealthChanged(down('camera', 'Offline'));

    await wait(30);
    expect(dispatch).toHaveBeenCalledTimes(1);
    await wait(30);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('starts the grace period again with the next problem', async () => {
    await listener.handleHealthChanged(down());
    await wait(40);
    await listener.handleHealthChanged(up());
    await wait(10);
    await listener.handleHealthChanged(down());

    await wait(59);
    expect(dispatch).not.toHaveBeenCalled();
    await wait(1);
    expect(sent()).toEqual(['Resource degraded: Printer | Offline']);
  });

  it('applies a changed grace period from the next problem on', async () => {
    await listener.handleHealthChanged(down());
    store.findResource.mockResolvedValue(resource(3600));

    await wait(60);
    expect(dispatch).toHaveBeenCalledTimes(1);

    await listener.handleHealthChanged(up());
    await listener.handleHealthChanged(down());
    await wait(3599);
    expect(dispatch).toHaveBeenCalledTimes(2);
    await wait(1);
    expect(dispatch).toHaveBeenCalledTimes(3);
  });

  it('waits the grace period for a first report that is already a problem', async () => {
    await listener.handleHealthChanged(new ResourceHealthChangedEvent(3, 'printer', UNHEALTHY, 'Offline', null));

    await wait(59);
    expect(dispatch).not.toHaveBeenCalled();
    await wait(1);
    expect(sent()).toEqual(['Resource degraded: Printer | Offline']);
  });

  it('collects the recipients when the grace period ends', async () => {
    const maintainer = { id: 2, email: 'maintainer@example.test', locale: 'en' };
    await listener.handleHealthChanged(down());
    rbac.getUserIdsWithPermission.mockResolvedValue([2]);
    store.findUsersByIds.mockResolvedValue([maintainer]);

    await wait(60);

    expect(store.findUsersByIds).toHaveBeenCalledWith([2]);
    expect(dispatch.mock.calls[0][0].recipients).toEqual([maintainer]);
  });

  it('describes a problem without a reason by its change of status', async () => {
    health.listForResource.mockResolvedValue([{ identifier: 'printer', status: UNHEALTHY, reason: null }]);
    await listener.handleHealthChanged(down());

    await wait(60);

    expect(sent()).toEqual(['Resource degraded: Printer | Printer changed from healthy to unhealthy']);
  });

  it('is cancelled by the recovery that clearing the entry reports', async () => {
    await listener.handleHealthChanged(down());
    // resource-health-clear.ts reports a removed unhealthy entry as healthy, without a reason.
    health.listForResource.mockResolvedValue([]);
    await listener.handleHealthChanged(new ResourceHealthChangedEvent(3, 'printer', HEALTHY, null, UNHEALTHY));
    await wait(60);

    expect(health.listForResource).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('sends nothing for a recovery that arrives while the grace period is still being read', async () => {
    await Promise.all([listener.handleHealthChanged(down()), listener.handleHealthChanged(up())]);
    expect(jest.getTimerCount()).toBe(0);
    await wait(600);

    expect(dispatch).not.toHaveBeenCalled();
  });

  it('still sends both without a grace period when the recovery arrives during the read', async () => {
    store.findResource.mockResolvedValue(resource(0));

    await Promise.all([listener.handleHealthChanged(down()), listener.handleHealthChanged(up())]);

    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('forgets waiting problems when the module is destroyed', async () => {
    await listener.handleHealthChanged(down());
    listener.onModuleDestroy();

    expect(jest.getTimerCount()).toBe(0);
    await wait(60);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not keep the process alive', async () => {
    jest.useRealTimers();
    const timeouts = jest.spyOn(global, 'setTimeout');

    await listener.handleHealthChanged(down());

    expect((timeouts.mock.results[0].value as NodeJS.Timeout).hasRef()).toBe(false);
    timeouts.mockRestore();
  });

  it('logs failures after the grace period and still sends the recovery', async () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await listener.handleHealthChanged(down());
    health.listForResource.mockRejectedValue(new Error('Database gone'));

    await wait(60);
    expect(dispatch).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('Database gone'), expect.anything());

    await listener.handleHealthChanged(up());
    expect(sent()).toEqual([expect.stringContaining('Resource recovered: Printer')]);
    logged.mockRestore();
  });
});
