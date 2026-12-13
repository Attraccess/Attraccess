import { ResourceFlowNodeType } from '@attraccess/application-models';
import { MqttMessageEvent } from '../../mqtt/mqtt-message.event';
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
    await custom.devices.update(node.deviceId, { name: 'Renamed', definition: door }, ACTOR);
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
});
