import { VendorId } from '@matter/main';
import { ApiError } from '../api-error';
import { GattCarrierError } from '../ble/gatt-carrier';
import type { RemoteBle } from '../ble/remote-ble';
import { SocketGattCarrier } from '../ble/socket-carrier';
import { BluetoothCarriers, CarrierUnavailableError, deviceMismatch, offeredServiceData } from './bluetooth';
import type { DecodedSetupCode } from './code';

const qr: DecodedSetupCode = {
  passcode: 20202021,
  discriminator: 0xa5c,
  vendorId: VendorId(0xfff1),
  productId: 0x8000,
};
const manual: DecodedSetupCode = { passcode: 20202021, shortDiscriminator: 0xa };

describe('deviceMismatch', () => {
  it.each([
    ['the long discriminator of a QR code', { discriminator: 0xa5c }, qr, false],
    ['another long discriminator', { discriminator: 0xa5d }, qr, true],
    ['the short discriminator of a manual code', { discriminator: 0xa00 }, manual, false],
    ['another short discriminator', { discriminator: 0xb5c }, manual, true],
    ['another vendor', { discriminator: 0xa5c, vendorId: 0x1234 }, qr, true],
    ['another product', { discriminator: 0xa5c, productId: 0x1234 }, qr, true],
    ['the same vendor and product', { discriminator: 0xa5c, vendorId: 0xfff1, productId: 0x8000 }, qr, false],
    ['nothing seen (a browser chooser shows no advertisement)', {}, qr, false],
    ['a vendor the manual code does not name', { vendorId: 0x1234, productId: 1 }, manual, false],
  ])('%s', (_name, device, code, mismatch) => {
    expect(deviceMismatch(device, code)).toBe(mismatch);
  });
});

describe('offeredServiceData', () => {
  const decode = (data: Uint8Array) => {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return {
      opcode: data[0],
      discriminator: view.getUint16(1, true),
      vendorId: view.getUint16(3, true),
      productId: view.getUint16(5, true),
    };
  };

  it('describes what the carrier saw', () => {
    expect(decode(offeredServiceData({ discriminator: 0xa5c, vendorId: 0x1234, productId: 7 }, qr))).toEqual({
      opcode: 0,
      discriminator: 0xa5c,
      vendorId: 0x1234,
      productId: 7,
    });
  });

  it('completes from the setup code where the carrier saw nothing', () => {
    expect(decode(offeredServiceData({}, qr))).toEqual({
      opcode: 0,
      discriminator: 0xa5c,
      vendorId: 0xfff1,
      productId: 0x8000,
    });
    expect(decode(offeredServiceData({}, manual))).toEqual({
      opcode: 0,
      discriminator: 0xa00,
      vendorId: 0,
      productId: 0,
    });
    expect(decode(offeredServiceData({}, { passcode: 1 }))).toMatchObject({ discriminator: 0 });
  });
});

describe('BluetoothCarriers', () => {
  const setup = (attachTimeoutMs = 60_000) => {
    const offers: { address: string; withdrawn: boolean }[] = [];
    let channelsClosed = 0;
    const ble = {
      offer: (device: { address: string }) => {
        const offer = { address: device.address, withdrawn: false };
        offers.push(offer);
        return () => (offer.withdrawn = true);
      },
      closeChannels: async () => void (channelsClosed += 1),
    } as unknown as RemoteBle;
    const carriers = new BluetoothCarriers(ble, attachTimeoutMs);
    const carrier = new SocketGattCarrier(() => undefined);
    return { carriers, carrier, offers, channelsClosed: () => channelsClosed };
  };

  it('hands the attached carrier to the waiting session, offers it and releases it once withdrawn', async () => {
    const { carriers, carrier, offers, channelsClosed } = setup();
    const waiting = carriers.waitFor('s1', new AbortController().signal);
    const release = jest.fn();
    carriers.attachCarrier('s1', carrier, release);
    expect(await waiting).toBe(carrier);
    expect(() => carriers.attachCarrier('s1', carrier, release)).toThrow(
      new ApiError('busy', 'This session already has its carrier.'),
    );

    const withdraw = carriers.offer('s1', carrier, Uint8Array.of(0));
    expect(offers).toEqual([{ address: 'carrier-s1', withdrawn: false }]);
    await withdraw();
    expect(offers[0].withdrawn).toBe(true);
    expect(channelsClosed()).toBe(1);
    expect(release).toHaveBeenCalledTimes(1);
    // The session is gone: a late attach finds nothing.
    expect(() => carriers.attachCarrier('s1', carrier, release)).toThrow(ApiError);
  });

  it('refuses a carrier for a session that does not wait for one', () => {
    const { carriers, carrier } = setup();
    expect(() => carriers.attachCarrier('unknown', carrier, () => undefined)).toThrow(
      'There is no Bluetooth commissioning session waiting for a carrier.',
    );
  });

  it('gives up when no carrier attaches in time', async () => {
    const { carriers } = setup(10);
    await expect(carriers.waitFor('s2', new AbortController().signal)).rejects.toEqual(
      new CarrierUnavailableError('carrier_error'),
    );
  });

  it('stops waiting when the session is aborted, and ending it releases nothing that was never attached', async () => {
    const { carriers } = setup();
    const abort = new AbortController();
    const waiting = carriers.waitFor('s3', abort.signal);
    abort.abort();
    await expect(waiting).rejects.toEqual(new GattCarrierError('carrier_error'));
    expect(() => carriers.end('s3')).not.toThrow();
  });
});
