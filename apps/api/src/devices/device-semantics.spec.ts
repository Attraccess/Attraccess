import { runDeviceSemantics } from './testing/device-semantics.test-cases';
import { FakeDeviceProvider } from './testing/fake-device-provider.test-fixture';

runDeviceSemantics('a provider in memory', async () => {
  const provider = new FakeDeviceProvider();
  return {
    provider,
    deviceId: 'plug',
    number: { part: 'main', state: 'power' },
    report: (value) => provider.set('power', value),
    disconnect: () => provider.disconnect(),
    reconnect: (value) => {
      provider.set('power', value);
      provider.reconnect();
    },
    remove: () => provider.forget(),
  };
});
