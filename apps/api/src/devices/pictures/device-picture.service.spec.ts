import { InMemoryDesiredStateStore } from '../testing/desired-state-store.test-fixture';
import type { DevicePictureRequest, DeviceProvider } from '@attraccess/plugins-backend-sdk';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { PICTURE_TIMEOUT_MS } from './device-picture.service';
import { testPictures } from './device-picture.test-fixture';
import { DeviceUploadCleanupService } from './device-upload-cleanup.service';

const HOUR = 60 * 60 * 1000;

describe('DevicePictureService', () => {
  let png: Buffer;
  let registry: DeviceProviderRegistry;
  let pictures: ReturnType<typeof testPictures>;
  const asked: string[] = [];
  let answer: (request: DevicePictureRequest) => Promise<unknown>;

  beforeAll(async () => {
    png = await sharp({ create: { width: 600, height: 300, channels: 4, background: '#ff000080' } })
      .png()
      .toBuffer();
  });

  const register = (key: string, version = '1.0.0') =>
    registry.register(
      key,
      {
        picture: (request: DevicePictureRequest) => {
          asked.push(`${key}:${request.kind}:${request.key}`);
          return answer(request);
        },
      } as unknown as DeviceProvider,
      'a-plugin',
      version,
    );

  beforeEach(() => {
    asked.length = 0;
    answer = async () => png;
    registry = new DeviceProviderRegistry();
    pictures = testPictures(registry);
  });
  afterEach(() => jest.useRealTimers());

  const device = (more: object = {}) => ({
    provider: 'shop',
    deviceId: '1',
    picture: { product: 'saw', logo: 'acme' },
    ...more,
  });
  const look = (subject = device()) => pictures.service.view(subject);
  const lookAgain = async (subject = device()) => {
    await look(subject);
    await pictures.service.settled();
    return look(subject);
  };
  const sources = (view: { images: { source: string }[] }) => view.images.map(({ source }) => source);

  it('answers at once, fetches in the background and keeps a small copy', async () => {
    register('shop');
    expect(await look()).toMatchObject({ images: [], pending: true });
    await pictures.service.settled();
    const view = await look();
    expect(view.pending).toBe(false);
    expect(sources(view)).toEqual(['product', 'logo']);
    const [name] = readdirSync(join(pictures.root, 'device-pictures', 'shared'));
    const stored = await sharp(join(pictures.root, 'device-pictures', 'shared', name)).metadata();
    expect([stored.width, stored.height, stored.hasAlpha]).toEqual([256, 128, true]);
  });

  it('asks once per picture, however many devices show it', async () => {
    register('shop');
    await pictures.service.views([device(), device({ deviceId: '2' })]);
    await pictures.service.settled();
    await lookAgain(device({ deviceId: '3' }));
    expect(asked.sort()).toEqual(['shop:logo:acme', 'shop:product:saw']);
  });

  it('does not wait for a provider that never answers, and shows the logo of another meanwhile', async () => {
    register('shop');
    // Three products hang, more than are asked for at once: the logo does not queue behind them.
    let finish: () => void = () => undefined;
    const hanging = new Promise<null>((resolve) => (finish = () => resolve(null)));
    answer = ({ kind }) => (kind === 'logo' ? Promise.resolve(png) : hanging);
    await pictures.service.views(['a', 'b', 'c'].map((product) => device({ picture: { product } })));
    await look();
    for (const end = Date.now() + 4_000; sources(await look()).length === 0 && Date.now() < end;)
      await new Promise((resolve) => setTimeout(resolve, 20));
    const view = await look();
    expect(sources(view)).toEqual(['logo']);
    expect(view.pending).toBe(true);
    finish();
    await pictures.service.settled();
  });

  it('gives up on a provider that never answers and tells it so', async () => {
    register('shop');
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    let given: AbortSignal | undefined;
    answer = ({ signal }) => {
      given = signal;
      return new Promise(() => undefined);
    };
    await look(device({ picture: { product: 'saw' } }));
    await jest.advanceTimersByTimeAsync(PICTURE_TIMEOUT_MS);
    await pictures.service.settled();
    expect(given?.aborted).toBe(true);
    expect([...pictures.store.rows.values()]).toMatchObject([{ status: 'error', failures: 1, claimedUntil: null }]);
  });

  it('waits longer after every failure, at most a week', async () => {
    register('shop');
    answer = async () => Promise.reject(new Error('offline'));
    const subject = device({ picture: { product: 'saw' } });
    const hours: number[] = [];
    for (let failure = 0; failure < 9; failure++) {
      await lookAgain(subject);
      const [row] = pictures.store.rows.values();
      hours.push(Math.round(((row.retryAt?.getTime() ?? 0) - Date.now()) / HOUR));
      row.retryAt = new Date(Date.now() - 1);
    }
    expect(hours).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 168]);
  });

  it.each([
    ['throws', async () => Promise.reject(new Error('broken'))],
    ['hands over something else', async () => 'not a picture'],
    ['hands over garbage', async () => Buffer.from('not a picture')],
  ])('shows no picture and waits an hour when the provider %s', async (_name, broken) => {
    register('shop');
    answer = broken;
    expect(await lookAgain()).toMatchObject({ images: [], pending: false });
    const [row] = pictures.store.rows.values();
    expect(row.status).toBe('error');
    expect(row.retryAt?.getTime()).toBeGreaterThan(Date.now() + HOUR - 10_000);
    expect(asked).toHaveLength(2);
  });

  it('remembers that there is no picture, for a week', async () => {
    register('shop');
    answer = async () => null;
    await lookAgain();
    await lookAgain();
    expect(asked).toHaveLength(2);
    for (const row of pictures.store.rows.values()) row.retryAt = new Date(Date.now() - 1);
    await lookAgain();
    expect(asked).toHaveLength(4);
  });

  it('says that a picture is being fetched also when it had none before', async () => {
    register('shop');
    answer = async () => null;
    await lookAgain();
    for (const row of pictures.store.rows.values()) row.retryAt = new Date(Date.now() - 1);
    let arrive: (bytes: Buffer) => void = () => undefined;
    const arriving = new Promise<Buffer>((resolve) => (arrive = resolve));
    answer = () => arriving;
    expect((await look()).pending).toBe(true);
    await new Promise(setImmediate);
    expect([...pictures.store.rows.values()].every(({ claimedUntil }) => claimedUntil !== null)).toBe(true);
    expect((await look()).pending).toBe(true);
    arrive(png);
    await pictures.service.settled();
    expect(await look()).toMatchObject({ pending: false, images: [{ source: 'product' }, { source: 'logo' }] });
  });

  it('asks a new version of the plugin again and keeps the old picture until it answers', async () => {
    const registration = register('shop');
    const before = await lookAgain();
    registration.unregister();
    register('shop', '2.0.0');
    answer = async () => Promise.reject(new Error('not yet'));
    const view = await lookAgain();
    expect(view.images).toEqual(before.images);
    expect(asked).toHaveLength(4);
  });

  it('replaces the picture by the one of a new version and deletes the old file', async () => {
    const registration = register('shop');
    const before = await lookAgain();
    registration.unregister();
    register('shop', '2.0.0');
    const after = await lookAgain();
    expect(sources(after)).toEqual(['product', 'logo']);
    expect(after.images).not.toEqual(before.images);
    expect(readdirSync(join(pictures.root, 'device-pictures', 'shared'))).toHaveLength(2);
  });

  it('fetches a picture again whose file is gone, once that was noticed at a start', async () => {
    register('shop');
    const before = await lookAgain();
    await pictures.service.forgetLost();
    expect((await look()).images).toEqual(before.images);
    rmSync(join(pictures.root, 'device-pictures', 'shared', before.images[1].url.split('/').at(-1) as string));
    await pictures.service.forgetLost();
    expect(sources(await look())).toEqual(['product']);
    expect(sources(await lookAgain())).toEqual(['product', 'logo']);
    expect(asked.sort()).toEqual(['shop:logo:acme', 'shop:logo:acme', 'shop:product:saw']);
  });

  it('puts an uploaded picture first, for that device only, until it is removed', async () => {
    register('shop');
    const file = { buffer: png, mimetype: 'image/png', originalname: 'a.png', size: png.length };
    await pictures.service.upload(device(), file as never);
    await pictures.service.upload(device(), file as never);
    expect(sources(await lookAgain())).toEqual(['upload', 'product', 'logo']);
    expect(sources(await look(device({ deviceId: '2' })))).toEqual(['product', 'logo']);
    expect(readdirSync(join(pictures.root, 'device-pictures', 'uploads'))).toHaveLength(1);
    expect(await pictures.service.removeUpload(device())).toBe(true);
    expect(await pictures.service.removeUpload(device())).toBe(false);
    expect(readdirSync(join(pictures.root, 'device-pictures', 'uploads'))).toHaveLength(0);
    expect(sources(await look())).toEqual(['product', 'logo']);
  });

  describe('uploads of devices that were deleted elsewhere', () => {
    let describeDevice: () => Promise<unknown>;
    let registration: ReturnType<DeviceProviderRegistry['register']>;
    let cleanup: DeviceUploadCleanupService;
    let desired: InMemoryDesiredStateStore;
    const left = async () => (await pictures.store.uploadsOf('shop')).length;

    beforeEach(async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
      registration = registry.register('shop', { describe: () => describeDevice() } as unknown as DeviceProvider);
      registration.setReady(true);
      desired = new InMemoryDesiredStateStore();
      await desired.saveMode({ provider: 'shop', deviceId: '2' }, 'none');
      await desired.saveMode({ provider: 'other', deviceId: '2' }, 'none');
      cleanup = new DeviceUploadCleanupService(registry, pictures.service, pictures.store, desired);
      cleanup.onModuleInit();
      await pictures.store.saveUpload({ provider: 'shop', deviceId: '1', filename: 'own.webp' });
      await pictures.store.saveUpload({ provider: 'other', deviceId: '1', filename: 'other.webp' });
    });
    afterEach(() => cleanup.onModuleDestroy());

    it('are deleted after the provider told a change and says the device is gone', async () => {
      describeDevice = async () => null;
      registration.changed();
      registration.changed();
      await jest.advanceTimersByTimeAsync(59_000);
      expect(await left()).toBe(1);
      await jest.advanceTimersByTimeAsync(1_000);
      expect(await left()).toBe(0);
      expect(await pictures.store.uploadsOf('other')).toHaveLength(1);
      // With the setting for the time after an interruption, once the picture is deleted from the disk: no timer.
      for (let turns = 0; turns < 10_000 && desired.interruptions.size > 1; turns++) await new Promise(setImmediate);
      expect([...desired.interruptions.keys()]).toEqual(['other/2']);
    });

    it('stay for the whole time again after the provider came back', async () => {
      describeDevice = async () => null;
      registration.changed();
      await jest.advanceTimersByTimeAsync(59_000);
      registration.setReady(false);
      registration.setReady(true);
      await jest.advanceTimersByTimeAsync(59_000);
      expect(await left()).toBe(1);
      await jest.advanceTimersByTimeAsync(1_000);
      expect(await left()).toBe(0);
    });

    it.each([
      [
        'has the device',
        async () => ({ id: '1', name: 'Saw', parts: [], health: { state: 'reachable' } }),
        () => undefined,
      ],
      ['cannot say', async () => Promise.reject(new Error('offline')), () => undefined],
      ['is not ready', async () => null, () => registration.setReady(false)],
      ['is gone, like a disabled plugin', async () => null, () => registration.unregister()],
    ])('stay while the provider %s', async (_name, answered, before) => {
      describeDevice = answered;
      registration.changed();
      before();
      await jest.advanceTimersByTimeAsync(120_000);
      expect(await left()).toBe(1);
      expect(desired.interruptions.size).toBe(2);
    });
  });

  it('ignores names it cannot use, and a provider without pictures', async () => {
    registry.register('shop', {} as DeviceProvider);
    const view = await lookAgain(device({ picture: { product: 7, logo: 'x'.repeat(201) } }));
    expect(view).toEqual({ provider: 'shop', product: null, logo: null, images: [], pending: false });
    expect(await look()).toMatchObject({ images: [], pending: false });
  });

  it('shows no picture instead of failing when the store does', async () => {
    register('shop');
    jest.spyOn(pictures.store, 'entries').mockRejectedValue(new Error('no database'));
    expect(await look()).toMatchObject({ images: [], pending: false });
  });
});
