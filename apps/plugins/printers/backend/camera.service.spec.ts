import type { PrinterConnection } from './drivers/contract';
import type { FakePrinterDevice } from './testing/fake-brand.test-utils';
import { actor, PrinterRig } from './testing/rig.test-utils';

const JPEG = Buffer.from([0xff, 0xd8, 1]);
const OTHER_JPEG = Buffer.from([0xff, 0xd8, 2]);

describe('the camera picture', () => {
  let rig: PrinterRig;
  let id: number;
  let device: FakePrinterDevice;
  let fetches: jest.SpyInstance;

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id, device } = await rig.addPrinter());
    device.report({});
    device.image = JPEG;
    fetches = jest.spyOn(rig.connections.connection(id) as PrinterConnection, 'cameraSnapshot');
  });
  afterEach(() => rig.stop());

  it('is shared for four seconds, with the type its bytes show', async () => {
    device.image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await expect(rig.camera.snapshot(id)).resolves.toMatchObject({ contentType: 'image/png' });
    rig.passes(3.9);
    await rig.camera.snapshot(id);
    expect(fetches).toHaveBeenCalledTimes(1);
    rig.passes(0.1);
    await rig.camera.snapshot(id);
    expect(fetches).toHaveBeenCalledTimes(2);
  });

  it('is asked for once however long the printer takes, and is fresh from the answer on', async () => {
    let answer: (image: unknown) => void = () => undefined;
    fetches.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = rig.camera.snapshot(id);
    rig.passes(20);
    const second = rig.camera.snapshot(id);
    answer({ contentType: 'image/jpeg', data: JPEG });
    await expect(Promise.all([first, second])).resolves.toEqual([expect.anything(), expect.anything()]);
    rig.passes(3);
    await rig.camera.snapshot(id);
    expect(fetches).toHaveBeenCalledTimes(1);
  });

  it('is nothing when the printer fails, sends rubbish or has no camera', async () => {
    fetches.mockRejectedValueOnce(new Error('offline'));
    await expect(rig.camera.snapshot(id)).resolves.toBeNull();
    // A failure is not asked again at once either.
    await expect(rig.camera.snapshot(id)).resolves.toBeNull();
    expect(fetches).toHaveBeenCalledTimes(1);
    rig.passes(5);
    device.image = Buffer.from('<html>');
    await expect(rig.camera.snapshot(id)).resolves.toBeNull();
    rig.passes(5);
    device.report({ capabilities: new Set() });
    await rig.camera.snapshot(id);
    expect(fetches).toHaveBeenCalledTimes(2);
  });

  it('goes with the printer and with its old address', async () => {
    await expect(rig.camera.snapshot(id)).resolves.toMatchObject({ data: JPEG });
    const moved = rig.brand.device('new.local');
    moved.report({});
    moved.image = OTHER_JPEG;
    // The same printer at another address.
    rig.brand.tests.set('new.local', { serial: 'printer.local' });
    await rig.admin.update(actor(1), id, { host: 'new.local' });
    await rig.connections.sync(id);
    await expect(rig.camera.snapshot(id)).resolves.toMatchObject({ data: OTHER_JPEG });
    await rig.admin.remove(actor(1), id);
    await rig.connections.sync(id);
    await expect(rig.camera.snapshot(id)).resolves.toBeNull();
  });
});
