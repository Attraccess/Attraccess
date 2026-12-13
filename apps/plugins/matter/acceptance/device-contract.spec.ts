// What Attraccess relies on in every device provider, with a Matter plug.
import { runDeviceProviderContract } from '../../../../libs/plugins-backend-sdk/src/lib/plugin-devices-contract.test-cases';
import { doorLock, meterPlug, streamOf } from '../backend/testing/devices.test-utils';
import { createMatterHarness } from '../backend/testing/matter-harness.test-utils';

runDeviceProviderContract('Matter', async () => {
  const h = createMatterHarness();
  h.fake.nodes = [meterPlug(), doorLock()];
  return {
    provider: h.provider,
    deviceId: '12',
    unknownDeviceId: '99',
    report: () => streamOf(h).watts(20),
    disconnect: () => h.fake.setState('degraded'),
    reconnect: () => h.fake.setState('connected'),
    stop: () => h.close(),
  };
});
