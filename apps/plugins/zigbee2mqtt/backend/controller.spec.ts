import type { AuthenticatedRequest, PluginAuditEvent } from '@attraccess/plugins-backend-sdk';
import { validatePluginAuditDomainDeclaration } from '@attraccess/plugins-backend-sdk';
import { ZIGBEE_AUDIT_DOMAIN } from './audit';
import { Zigbee2MqttController } from './controller';
import { FirmwareService } from './features/firmware.service';
import { EXPOSES, fakeDevice } from './testing/devices.fixture';
import { pause, Zigbee2MqttRig } from './testing/rig.test-utils';

const PLUG = '0x00158d0001111111';
const REQUEST = { user: { id: 7, authenticationMethod: 'session' } } as unknown as AuthenticatedRequest;

describe('what people do to a Zigbee network', () => {
  let rig: Zigbee2MqttRig;
  let firmware: FirmwareService;
  let controller: Zigbee2MqttController;
  const record = jest.fn<Promise<{ status: 'recorded' }>, [PluginAuditEvent]>();
  const asked = (command: string) =>
    rig.broker.published
      .filter(({ topic }) => topic === `zigbee2mqtt/bridge/request/${command}`)
      .map(({ payload, qos }) => ({ ...(JSON.parse(payload) as Record<string, unknown>), qos }));

  beforeEach(async () => {
    record.mockReset().mockResolvedValue({ status: 'recorded' });
    rig = new Zigbee2MqttRig();
    Object.assign(rig.context, { audit: { record } });
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug, { ota: true })];
    await rig.start();
    firmware = new FirmwareService(rig.bridges);
    controller = new Zigbee2MqttController(rig.context, rig.bridges, firmware);
  });
  afterEach(() => {
    firmware.onModuleDestroy();
    return rig.stop();
  });

  it('is in the audit log, with who did it and in fields the host takes', async () => {
    const created = await controller.create({ name: 'Barn', mqttServerId: 2, baseTopic: 'barn' }, REQUEST);
    await controller.update(created.id, { mqttServerId: 2, baseTopic: 'shed' }, REQUEST);
    await controller.delete(created.id, REQUEST);
    const { id } = rig.connection.config;
    await controller.startPairing(id, REQUEST);
    await controller.installFirmware(PLUG, REQUEST);
    await controller.forceRemove(PLUG, REQUEST);

    const events = record.mock.calls.map(([event]) => event);
    const barn = { mqttServerId: 2, baseTopic: 'shed' };
    const plug = { mqttServerId: 1, baseTopic: 'zigbee2mqtt', device: PLUG, deviceName: 'Saw plug' };
    expect(events.map(({ action, subject, details }) => [action, subject.id, details])).toEqual([
      ['zigbee.connection_created', created.id, { name: 'Barn', mqttServerId: 2, baseTopic: 'barn' }],
      ['zigbee.connection_updated', created.id, barn],
      ['zigbee.connection_deleted', created.id, barn],
      ['zigbee.pairing_started', id, { mqttServerId: 1, baseTopic: 'zigbee2mqtt' }],
      ['zigbee.firmware_update_started', id, plug],
      ['zigbee.device_force_removed', id, plug],
    ]);
    const { actions } = validatePluginAuditDomainDeclaration(ZIGBEE_AUDIT_DOMAIN);
    for (const event of events) {
      expect(event).toMatchObject({ principal: { userId: 7, authenticationMethod: 'session' }, outcome: 'succeeded' });
      const policy = actions.find(({ action }) => action === event.action);
      expect(policy?.subjectTypes).toContain(event.subject.type);
      expect(Object.keys(policy?.details ?? {})).toEqual(expect.arrayContaining(Object.keys(event.details)));
    }
  });

  it('is not recorded when Zigbee2MQTT refuses it, and is done when it cannot be recorded', async () => {
    rig.z2m.errors.set('device/remove', 'Failed to remove device');
    await expect(controller.forceRemove(PLUG, REQUEST)).rejects.toThrow('Failed to remove device');
    expect(record).not.toHaveBeenCalled();
    rig.z2m.errors.clear();
    record.mockRejectedValue(new Error('the log is full'));
    await controller.forceRemove(PLUG, REQUEST);
    await pause();
    expect(rig.connection.inventory?.devices).toEqual([]);
    expect(rig.warn).toHaveBeenCalledWith(expect.stringContaining('the log is full'));
  });

  it('removes a device that does not answer by force, and only when that is asked for', async () => {
    rig.z2m.devices.push(fakeDevice('0x00158d0002222222', 'Button', EXPOSES.button));
    rig.z2m.list();
    await pause();
    await rig.provider.remove('0x00158d0002222222');
    await controller.forceRemove(PLUG, REQUEST);
    const [plain, forced] = asked('device/remove');
    expect(plain).not.toHaveProperty('force');
    expect(forced).toMatchObject({ id: PLUG, force: true, qos: 0 });
  });

  it('sets a device up again: it is read anew, then configured', async () => {
    await controller.setUp(PLUG);
    expect(asked('device/interview')).toMatchObject([{ id: PLUG }]);
    expect(asked('device/configure')).toMatchObject([{ id: PLUG }]);
    // Many devices have nothing to configure.
    rig.z2m.errors.set('device/configure', "Device 'Saw plug' cannot be configured");
    await expect(controller.setUp(PLUG)).resolves.toBeUndefined();
    rig.z2m.errors.set('device/configure', 'no answer');
    await expect(controller.setUp(PLUG)).rejects.toThrow('no answer');
    rig.z2m.errors.set('device/interview', 'the device sleeps');
    await expect(controller.setUp(PLUG)).rejects.toThrow('the device sleeps');
    expect(asked('device/configure')).toHaveLength(3);
  });
});
