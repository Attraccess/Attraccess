// What the device nodes promise, with a Matter plug: the real device services of the API over this plugin's provider.
import { runDeviceSemantics } from '../../../api/src/devices/testing/device-semantics.test-cases';
import { ACTIVE_POWER, CLUSTERS, meterPlug, streamOf } from '../backend/testing/devices.test-utils';
import { createMatterHarness, FABRIC_ID } from '../backend/testing/matter-harness.test-utils';

runDeviceSemantics('a Matter plug', async () => {
  const h = createMatterHarness();
  const stream = streamOf(h);
  let watts = 0;
  const address = { clusterId: CLUSTERS.power, attributeId: ACTIVE_POWER };
  const set = (value: number) => {
    watts = value;
    h.fake.attributes.set('12', [{ endpointId: 1, ...address, value: (value * 1000) as never }]);
  };
  h.fake.nodes = [meterPlug()];
  h.fake.handlers['attributes.read'] = () => ({
    fabricId: FABRIC_ID,
    nodeId: '12',
    endpointId: 1,
    observedAt: new Date().toISOString(),
    values: [{ ...address, value: watts * 1000 }],
    errors: [],
  });
  set(0);
  return {
    provider: h.provider,
    deviceId: '12',
    number: { part: '1', state: 'electricalPower.activePower' },
    report: (value) => {
      set(value);
      return stream.watts(value);
    },
    disconnect: () => h.fake.setState('degraded'),
    reconnect: (value) => {
      set(value);
      h.fake.setState('connected');
    },
    remove: () => {
      h.fake.nodes = [];
      h.bus.inventoryChanged();
    },
    stop: () => h.close(),
  };
});
