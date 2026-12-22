import { describe, expect, it } from 'vitest';
import type { ReaderScanDevice } from './bluetoothApi';
import { sortReaderDevices } from './sortReaderDevices';

const device = (address: string, rssi?: number, name?: string): ReaderScanDevice => ({
  address,
  addressType: 'random',
  ...(rssi === undefined ? {} : { rssi }),
  ...(name === undefined ? {} : { name }),
  discriminator: 0x123,
  vendorId: 1,
  productId: 2,
});

describe('sortReaderDevices', () => {
  it('puts the strongest signal first and an unknown signal last, ties by name, then address', () => {
    const found = [
      device('AA:00', undefined, 'Lamp'),
      device('AA:01', -80, 'Plug'),
      device('AA:03', -50),
      device('AA:02', -50),
      device('AA:04', -50, 'Bulb'),
      device('AA:05', undefined),
    ];
    expect(sortReaderDevices(found).map((d) => d.address)).toEqual([
      // -50: the name, or the address when there is none: "AA:02" < "AA:03" < "Bulb".
      'AA:02',
      'AA:03',
      'AA:04',
      'AA:01',
      // Both unknown: by name or address, "AA:05" < "Lamp".
      'AA:05',
      'AA:00',
    ]);
  });

  it('leaves the given list as it was', () => {
    const found = [device('AA:01', -90), device('AA:02', -40)];
    sortReaderDevices(found);
    expect(found.map((d) => d.address)).toEqual(['AA:01', 'AA:02']);
  });
});
