import type { FakeBleHost } from './plugin-ble-fake';
import type { PluginBleContext, PluginBleProfileDefinition, PluginBleWatchReaderState } from './plugin-ble';
import {
  bytes,
  seedBleContract,
  type BleContractFactory,
  type BleContractSubject,
} from './plugin-ble-contract.test-cases';

const FFF6 = '0000fff6-0000-1000-8000-00805f9b34fb';
const MATTER_ADDRESS = 'aa:bb:cc:dd:ee:42';

/** A profile that finds devices only by service data (Matter commissionable devices advertise `fff6` that way). */
const SERVICE_DATA_PROFILE: PluginBleProfileDefinition = {
  id: 'by-service-data',
  advertisement: { serviceDataUuids: ['fff6'] },
  services: [{ uuid: 'fff6', characteristics: [{ key: 'c3', uuid: 'fff7', operations: ['read'], maxReadBytes: 8 }] }],
};

/**
 * Fourth part of the shared contract suite: advertisement service data (AD types 0x16/0x20/0x21). Readers report it
 * in scans and watch events and filter on `serviceDataUuids`; firmware without it refuses such profiles with
 * `no-service-data` and leaves every other profile alone.
 */
export function defineBleContractServiceDataSuite(name: string, create: BleContractFactory): void {
  describe(`plugin BLE contract (service data): ${name}`, () => {
    let subject: BleContractSubject;
    let host: FakeBleHost;
    let a: PluginBleContext;

    beforeEach(async () => {
      subject = await create();
      host = subject.host;
      a = host.contextFor('plugin-a');
      await seedBleContract(host, a);
      a.registerProfile(SERVICE_DATA_PROFILE);
      host.addPeripheral({
        readerId: 1,
        address: MATTER_ADDRESS,
        addressType: 'random',
        advertisement: {
          rssi: -61,
          serviceUuids: [],
          serviceData: [{ uuid: 'fff6', data: bytes(0, 0x00, 0x0f, 1, 2) }],
        },
        characteristics: { fff7: { value: bytes(1) } },
      });
    });

    afterEach(async () => {
      await subject.dispose();
    });

    it('normalizes service data UUIDs in the profile', () => {
      expect(a.registerProfile(SERVICE_DATA_PROFILE).advertisement?.serviceDataUuids).toEqual([FFF6]);
    });

    it('finds a device by service data alone and reports the data', async () => {
      const results = await a.scan(1, SERVICE_DATA_PROFILE.id);
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ address: MATTER_ADDRESS.toUpperCase(), rssi: -61, serviceUuids: [] });
      expect(results[0].serviceData).toHaveLength(1);
      expect(results[0].serviceData[0].uuid).toBe(FFF6);
      expect(Array.from(results[0].serviceData[0].data)).toEqual([0, 0x00, 0x0f, 1, 2]);
    });

    it('reports empty service data for devices without it', async () => {
      const results = await a.scan(1, 'demo-device');
      expect(results.map((result) => result.serviceData)).toEqual([[]]);
    });

    it('refuses a service data profile on firmware without it, and still scans other profiles', async () => {
      host.setReaderServiceDataSupported(1, false);
      await expect(a.scan(1, SERVICE_DATA_PROFILE.id)).rejects.toMatchObject({
        code: 'READER_UNSUPPORTED',
        detail: 'no-service-data',
      });
      await expect(a.scan(1, 'demo-device')).resolves.toHaveLength(1);
    });

    it('watches by service data, and reports unsupported on firmware without it', async () => {
      if (!a.watch) return;
      const events: string[] = [];
      const statuses: PluginBleWatchReaderState[] = [];
      const watch = await a.watch(SERVICE_DATA_PROFILE.id, (event) => void events.push(event.address), {
        readerIds: [1],
        onReaderStatus: (state) => void statuses.push(state),
      });
      await host.advance(0);
      await host.advertise(1, {
        address: MATTER_ADDRESS,
        addressType: 'random',
        serviceUuids: [],
        manufacturerData: [],
        serviceData: [{ uuid: 'fff6', data: bytes(0, 1) }],
      });
      await host.advance(0);
      expect(events).toEqual([MATTER_ADDRESS.toUpperCase()]);

      host.setReaderServiceDataSupported(1, false);
      await host.advance(0);
      expect(watch.readers()).toEqual([{ readerId: 1, status: 'unsupported', detail: 'no-service-data' }]);
      expect(statuses.at(-1)).toEqual({ readerId: 1, status: 'unsupported', detail: 'no-service-data' });
      await watch.close();
    });
  });
}
