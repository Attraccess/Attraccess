import type { FlowNodeRecord } from '@attraccess/application-models';
import { DeviceTargetGoneError } from '../../../devices/errors';
import { runDeviceNode } from './device-node-failure';

const node = {
  data: { provider: 'custom', deviceId: '1b2c', part: 'main', label: 'meter' },
} as unknown as FlowNodeRecord;
const fail = (error: Error) => runDeviceNode(node, () => Promise.reject(error));

it.each([
  [
    'names the device when only something of it is gone',
    new DeviceTargetGoneError('No state.', 'Laser plug'),
    'Laser plug',
  ],
  ['has only the ID of a device that is gone', new DeviceTargetGoneError('No device.'), '1b2c'],
])('a failed device node %s', async (_, error, deviceName) => {
  await expect(fail(error)).rejects.toMatchObject({
    payload: { meter: { deviceId: '1b2c', deviceName, available: false, reason: error.message } },
  });
});
