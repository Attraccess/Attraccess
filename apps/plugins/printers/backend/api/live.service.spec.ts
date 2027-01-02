import { SystemEvent, type PluginLiveTopic } from '@attraccess/plugins-backend-sdk';
import { PrinterRig } from '../testing/rig.test-utils';
import { PrinterLive } from './live.service';

describe('printer live updates', () => {
  let rig: PrinterRig;
  let live: PrinterLive;
  let topic: PluginLiveTopic;
  let id: number;
  let updates: number;
  const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id } = await rig.addPrinter());
    Object.assign(rig.context, {
      liveUpdates: { register: (definition: PluginLiveTopic) => ((topic = definition), () => undefined) },
    });
    live = new PrinterLive(rig.context, rig.store, rig.connections, rig.recorder, rig.queries);
    live.throttleMs = 1;
    live.sessionCheckMs = 20;
    live.onModuleInit();
  });
  afterEach(async () => {
    live.onModuleDestroy();
    await rig.stop();
  });

  const subscribe = () => {
    updates = 0;
    return topic.source({ topic: 'printer', identifier: String(id) }, { id: 1 } as never).subscribe(() => updates++);
  };

  it.each([
    SystemEvent.RESOURCE_USAGE_SESSION_STARTED,
    SystemEvent.RESOURCE_USAGE_SESSION_TAKEN_OVER,
    SystemEvent.RESOURCE_USAGE_SESSION_ENDED,
  ])('tells open pages about %s on the resource of the printer', async (event) => {
    live.sessionCheckMs = 60_000;
    const subscription = subscribe();
    await wait();
    updates = 0;
    rig.emit(event, { resourceId: 2 });
    await wait();
    expect(updates).toBe(0);
    rig.emit(event, { resourceId: 1 });
    await wait();
    expect(updates).toBe(1);
    subscription.unsubscribe();
  });

  it('notices sessions that another API instance started and ended', async () => {
    const subscription = subscribe();
    await wait();
    // Once at the beginning, for a change between the page's own read and this subscription; then only for changes.
    expect(updates).toBe(1);
    rig.host.sessions.push({ usageId: 1, userId: 7, resourceId: 1, startTime: rig.now });
    await wait();
    expect(updates).toBe(2);
    rig.endSessions();
    await wait();
    expect(updates).toBe(3);
    subscription.unsubscribe();
  });
});
