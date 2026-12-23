import { DevicePicture, DevicePictureUpload } from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';
import type { PictureKey } from '../../../devices/pictures/device-picture-store.port';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmDevicePictureStore } from './typeorm-device-picture.store';

const plug: PictureKey = { provider: 'mqtt', kind: 'product', key: 'ZNCZ02LM' };
const logo: PictureKey = { provider: 'mqtt', kind: 'logo', key: 'zigbee2mqtt' };
const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));

describe('TypeOrmDevicePictureStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmDevicePictureStore;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmDevicePictureStore(
      source.getRepository(DevicePicture),
      source.getRepository(DevicePictureUpload),
    );
  });

  afterEach(() => closeTestDataSource(source));

  it('lets one instance ask for a picture at a time', async () => {
    const claims = await Promise.all([store.claim(plug, at(0), at(60)), store.claim(plug, at(0), at(60))]);
    expect(claims.filter(Boolean)).toEqual([
      {
        ...plug,
        status: 'pending',
        filename: null,
        version: '',
        failures: 0,
        retryAt: null,
        claimedUntil: at(60),
        updatedAt: expect.any(Date),
      },
    ]);
    expect(await store.claim(plug, at(30), at(90))).toBeNull();
    expect(await store.claim(plug, at(61), at(120))).toMatchObject({ claimedUntil: at(120) });
    await store.release(plug);
    expect(await store.claim(plug, at(62), at(120))).not.toBeNull();
  });

  it('keeps the answer, ends the claim with it and reads exactly the keys asked for', async () => {
    await store.claim(plug, at(0), at(60));
    await store.claim(logo, at(0), at(60));
    const answer = { status: 'error', filename: 'a.webp', version: '2.0.0', failures: 3, retryAt: at(3600) } as const;
    await store.answer(plug, answer);
    expect(await store.entries([plug])).toEqual([expect.objectContaining({ ...plug, ...answer, claimedUntil: null })]);
    expect(await store.entries([])).toEqual([]);
  });

  it('forgets a picture only while it has the file that is gone', async () => {
    await store.claim(plug, at(0), at(60));
    await store.claim(logo, at(0), at(60));
    await store.answer(plug, { status: 'ok', filename: 'a.webp', version: '', failures: 0, retryAt: null });
    expect(await store.stored()).toEqual([{ ...plug, filename: 'a.webp' }]);
    await store.forget(plug, 'older.webp');
    expect(await store.entries([plug])).toHaveLength(1);
    await store.forget(plug, 'a.webp');
    expect(await store.entries([plug])).toEqual([]);
  });

  it('takes two first uploads for one device at the same time', async () => {
    const device = { provider: 'http', deviceId: 'a' };
    const names = ['first.webp', 'second.webp'];
    const replaced = await Promise.all(names.map((filename) => store.saveUpload({ ...device, filename })));
    const [kept] = await store.uploadsOf('http');
    expect(replaced.filter(Boolean)).toEqual(names.filter((name) => name !== kept.filename));
  });

  it('keeps one upload per device and says which file it replaced or removed', async () => {
    const device = { provider: 'http', deviceId: 'a' };
    const other = { provider: 'http', deviceId: 'b' };
    expect(await store.saveUpload({ ...device, filename: 'first.webp' })).toBeNull();
    expect(await store.saveUpload({ ...device, filename: 'second.webp' })).toBe('first.webp');
    await store.saveUpload({ ...other, filename: 'other.webp' });
    expect(await store.uploads([device])).toEqual([expect.objectContaining({ ...device, filename: 'second.webp' })]);
    expect(await store.removeUpload(device)).toBe('second.webp');
    expect(await store.removeUpload(device)).toBeNull();
    expect(await store.uploads([device, other])).toEqual([expect.objectContaining(other)]);
  });
});
