import { ResourceFlowNodeType } from '@attraccess/application-models';
import { MqttMessageEvent } from '../../mqtt/mqtt-message.event';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceFlowRig, eventually, quiet } from '../testing/device-flow-rig.test-fixture';
import { ACTOR, BROKER, CustomDeviceRig } from './testing/custom-device-rig.test-fixture';

const EVENT = ResourceFlowNodeType.INPUT_DEVICE_EVENT;

const door = {
  connections: [{ id: 'broker', kind: 'mqtt' as const, serverId: BROKER }],
  events: [{ key: 'door', name: 'Door', connectionId: 'broker', topic: 'door/+', includeRetained: true }],
};

describe('device nodes with messages the broker keeps', () => {
  let custom: CustomDeviceRig;
  let rig: DeviceFlowRig;
  let node: { provider: string; deviceId: string; part: string; event: string };

  const offer = () => {
    rig = new DeviceFlowRig();
    rig.offer('tested', custom.provider);
  };

  beforeEach(async () => {
    custom = new CustomDeviceRig();
    node = { provider: 'tested', deviceId: await custom.add(door), part: 'main', event: 'door' };
    custom.broker.send(BROKER, 'door/a', { open: true }, true);
  });

  afterEach(async () => {
    await rig.stop();
    custom.stop();
  });

  it('starts a flow once for a kept message, not again when the device is edited', async () => {
    offer();
    const trigger = rig.addNode(EVENT, node);
    await rig.start();
    await eventually(() => expect(rig.startsOf(trigger)).toHaveLength(1));
    expect(rig.startsOf(trigger)[0]).toMatchObject({ data: { topic: 'door/a', payload: { open: true } } });
    await custom.devices.update('mqtt', node.deviceId, { name: 'Renamed', definition: door }, ACTOR);
    await quiet();
    expect(rig.startsOf(trigger)).toHaveLength(1);
    custom.broker.send(BROKER, 'door/a', { open: false }, true);
    await eventually(() => expect(rig.startsOf(trigger)).toHaveLength(2));
  });

  it('starts it also for a message that came before this instance was the one to start flows', async () => {
    offer();
    // A read node of another flow has the device observed already.
    const release = rig.watch.watch('tested', node.deviceId);
    await eventually(() => expect(custom.topics.kept(BROKER, 'door/+')).toHaveLength(1));
    const trigger = rig.addNode(EVENT, node);
    await rig.start();
    await eventually(() => expect(rig.startsOf(trigger)).toHaveLength(1));
    release();
  });

  it('lets a wait end with the next message, not with one from before', async () => {
    offer();
    rig.addNode(ResourceFlowNodeType.PROCESSING_DEVICE_WAIT, { ...node, waitFor: 'event' });
    await rig.start();
    await eventually(() => expect(custom.topics.kept(BROKER, 'door/+')).toHaveLength(1));
    const waiting = rig.waits.wait({ ...node, waitFor: 'event', timeout: 5 });
    await quiet();
    custom.broker.send(BROKER, 'door/b', 'closed');
    await expect(waiting).resolves.toMatchObject({ data: { topic: 'door/b', payload: 'closed' } });
  });

  it('lets a wait time out when messages come only on another topic or from another server', async () => {
    offer();
    rig.addNode(ResourceFlowNodeType.PROCESSING_DEVICE_WAIT, { ...node, waitFor: 'event' });
    await rig.start();
    await eventually(() => expect(custom.topics.kept(BROKER, 'door/+')).toHaveLength(1));
    const waiting = rig.waits.wait({ ...node, waitFor: 'event', timeout: 1 });
    await quiet();
    custom.broker.send(BROKER, 'window/a', 'open');
    const elsewhere = new MqttMessageEvent(BROKER + 1, 'door/b', 'open', Buffer.from('open'), false);
    custom.broker.events.emit(MqttMessageEvent.EVENT_NAME, elsewhere);
    await expect(waiting).resolves.toMatchObject({ outcome: 'timeout' });
  });

  it('starts a flow for JSON that nests thousands of levels deep, with the text', async () => {
    offer();
    const trigger = rig.addNode(EVENT, node);
    await rig.start();
    await eventually(() => expect(rig.startsOf(trigger)).toHaveLength(1));
    const deep = '['.repeat(20_000) + ']'.repeat(20_000);
    custom.broker.send(BROKER, 'door/b', deep);
    await eventually(() => expect(rig.startsOf(trigger)).toHaveLength(2));
    expect(rig.startsOf(trigger)[1]).toMatchObject({ data: { topic: 'door/b', payload: deep } });
  });

  describe('when several topics of devices match one message', () => {
    const state = {
      key: 'state',
      name: 'State',
      type: 'text' as const,
      source: { kind: 'mqtt' as const, connectionId: 'broker', topic: 'plug/button' },
    };
    const button = { key: 'button', name: 'Button', connectionId: 'broker', topic: 'plug/#' };
    const { connections } = door;

    const pressTwice = async (deviceId: string) => {
      offer();
      const trigger = rig.addNode(EVENT, { provider: 'tested', deviceId, part: 'main', event: 'button' });
      await rig.start();
      await eventually(() => expect(custom.broker.filters(BROKER)).toContain('plug/#'));
      await quiet();
      custom.broker.send(BROKER, 'plug/button', 'press');
      await quiet();
      expect(rig.startsOf(trigger)).toHaveLength(1);
      // The same text once more is another press.
      custom.broker.send(BROKER, 'plug/button', 'press');
      await eventually(() => expect(rig.startsOf(trigger)).toHaveLength(2));
    };

    it('starts a flow once per message for one device', async () => {
      await pressTwice(await custom.add({ connections, states: [state], events: [button] }));
    });

    it('starts it once per message for two devices', async () => {
      const other = await custom.add({ connections, states: [state] }, 'Other');
      const id = await custom.add({ connections, events: [button] });
      const observer = new DeviceWatchService(custom.registry);
      const release = observer.watch('mqtt', other);
      await eventually(() => expect(custom.broker.filters(BROKER)).toContain('plug/button'));
      await pressTwice(id);
      release();
      observer.onModuleDestroy();
    });
  });
});

describe('device health nodes of a device that is observed already', () => {
  it('start with the opt-in for a device that was found offline before this instance was the one to start flows', async () => {
    const custom = new CustomDeviceRig();
    const rig = new DeviceFlowRig();
    rig.offer('tested', custom.provider);
    const deviceId = await custom.add({
      connections: door.connections,
      availability: { connectionId: 'broker', topic: 'plug/LWT', online: 'Online', offline: 'Offline' },
    });
    custom.broker.send(BROKER, 'plug/LWT', 'Offline', true);
    const release = rig.watch.watch('tested', deviceId);
    await eventually(() => {
      const model = rig.watch.model('tested', deviceId);
      expect(model?.health.state).toBe('unreachable');
      expect(model?.interruption).not.toBeNull();
    });
    const trigger = rig.addNode(ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED, {
      provider: 'tested',
      deviceId,
      startWhen: 'becomes',
      states: ['reachable', 'unreachable'],
      checkCurrent: true,
    });
    await rig.start();
    expect(rig.startsOf(trigger)).toEqual([expect.objectContaining({ health: 'unreachable', previousHealth: null })]);
    release();
    await rig.stop();
    custom.stop();
  });
});
