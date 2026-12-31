// The photos an iPad takes after a wrong PIN: who may send one, who gets to see one, and when they are gone.
import { AuditLog, AuditPhoto } from '@attraccess/database-entities';
import { Logger } from '@nestjs/common';
import { rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { AuditPhotoCleanupService } from '../../audit/photos/audit-photo-cleanup.service';
import { AUDIT_PHOTO_DIRECTORY } from '../../audit/photos/audit-photo-file-storage';
import { AUDIT_PHOTO_STORE, type AuditPhotoStore } from '../../audit/photos/audit-photo-store.port';
import {
  BOTH_CAMERAS,
  madeUpPhoto,
  PinAuditRig,
  type PinClient,
  pinEvent,
  wrongPin,
} from '../../database/adapters/companion/pin-audit-rig.test-fixture';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from '../companion-device.port';
import { ALL_TRIES_WITH_PHOTOS_PER_HOUR, PIN_TRIES_WITH_PHOTOS_PER_HOUR } from './pin-events.service';
import { PinPhotoSettingsService } from './pin-photo-settings.service';

jest.setTimeout(120_000);

type Entry = { operationId: string; photos?: { camera: string; state: string; reason: string | null }[] };

describe('photos after a wrong PIN', () => {
  let rig: PinAuditRig;
  let ipad: PinClient;
  let photo: Buffer;
  const start = async (nodes = 1) => {
    rig = await PinAuditRig.create(nodes);
    ipad = await rig.ipadWithPhotos();
  };
  beforeAll(async () => (photo = await madeUpPhoto()));
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(async () => {
    jest.restoreAllMocks();
    await rig.close();
  });

  /** A wrong PIN whose photos the server waits for. */
  const attempt = async (more = {}) => {
    const event = wrongPin({ cameras: BOTH_CAMERAS, ...more });
    const answer = await ipad.report(event);
    return { id: event.id, answer };
  };
  const token = async (id: string, camera = 'front') => (await ipad.offerPhoto(id, camera)).token;
  const listed = async (): Promise<Entry[]> => (await (await rig.view('')).json()).items;

  it('keeps both, smaller and without what the camera wrote about the place, for readers of the audit log', async () => {
    await start(2);
    const { id, answer } = await attempt();
    expect(answer).toMatchObject({ status: 'recorded', photos: true });
    expect((await listed())[0].photos).toEqual([
      expect.objectContaining({ camera: 'front', state: 'waiting', reason: null }),
      expect.objectContaining({ camera: 'back', state: 'waiting', reason: null }),
    ]);
    // The upload may reach another node than the socket is connected to.
    for (const camera of ['front', 'back'])
      expect((await rig.upload(await token(id, camera), photo, { node: rig.nodes[1] })).status).toBe(204);

    expect((await listed())[0].photos).toEqual([
      expect.objectContaining({ camera: 'front', state: 'stored' }),
      expect.objectContaining({ camera: 'back', state: 'stored' }),
    ]);
    const response = await rig.view(`/photos/${id}/front`, { node: rig.nodes[1] });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    const image = Buffer.from(await response.arrayBuffer());
    expect(await sharp(image).metadata()).toMatchObject({ format: 'jpeg', width: 1280, height: 960 });
    expect((await sharp(image).metadata()).exif).toBeUndefined();
    expect(image.includes('secret place')).toBe(false);
    expect((await rig.view(`/photos/${id}/front`, { permissions: null })).status).toBe(401);
    expect((await rig.view(`/photos/${id}/front`, { permissions: 'resources.update' })).status).toBe(403);
  });

  it('has nothing at an address that does not exist', async () => {
    await start();
    const { id } = await attempt();
    for (const path of [`${id}/front`, `${id}/side`, 'not-an-id/front', `${pinEvent('x').id}/back`])
      expect((await rig.view(`/photos/${path}`)).status).toBe(404);
  });

  it('takes a photo once, also when the iPad did not hear that it arrived', async () => {
    await start();
    const { id } = await attempt();
    const first = await token(id);
    expect((await rig.upload(first, photo)).status).toBe(204);
    const [{ filename }] = (await rig.photos()).filter(({ camera }) => camera === 'front');
    expect((await rig.upload(first, await madeUpPhoto(40, 40))).status).toBe(204);
    expect(await ipad.offerPhoto(id, 'front')).toMatchObject({ status: 'done' });
    expect((await rig.photos()).find(({ camera }) => camera === 'front')).toMatchObject({ filename, state: 'stored' });
    expect(await rig.files()).toHaveLength(1);
  });

  it('refuses photos of other devices, of other entries and with a used up permission', async () => {
    await start();
    const { id } = await attempt();
    const other = await rig.ipadWithPhotos();
    expect(await other.offerPhoto(id, 'front')).toMatchObject({ status: 'done' });
    const correct = pinEvent('pin_entered', { cameras: BOTH_CAMERAS });
    expect(await ipad.report(correct)).toMatchObject({ status: 'recorded', photos: false });
    expect(await ipad.offerPhoto(correct.id, 'front')).toMatchObject({ status: 'done' });
    expect(await ipad.offerPhoto(pinEvent('x').id, 'front')).toMatchObject({ status: 'done' });
    expect(ipad.received('COMPANION_PIN_PHOTO_ANSWER').some((answer) => 'token' in answer)).toBe(false);

    for (const wrong of ['', 'made-up', 'undefined']) expect((await rig.upload(wrong, photo)).status).toBe(404);
    const late = await token(id);
    await rig.source.getRepository(AuditPhoto).update({ operationId: id }, { uploadUntil: new Date(Date.now() - 1) });
    expect((await rig.upload(late, photo)).ok).toBe(false);
    expect(await rig.files()).toEqual([]);
    // It may ask again.
    expect((await rig.upload(await token(id), photo)).status).toBe(204);
  });

  it.each([
    ['too large', () => Buffer.alloc(2 * 1024 * 1024 + 1), 'image/jpeg', 413],
    ['not a photo', () => Buffer.from('<svg onload="x"/>'), 'image/jpeg', 400],
    ['of another kind', () => photo, 'image/png', 415],
  ])('refuses a file that is %s', async (_, body, type, status) => {
    await start();
    const { id } = await attempt();
    expect((await rig.upload(await token(id), body(), { type })).status).toBe(status);
    expect(await rig.files()).toEqual([]);
  });

  it('shows why there is no photo', async () => {
    await start();
    const { id } = await attempt({
      cameras: [{ camera: 'front', problem: 'in_use' }, { camera: 'back' }],
    });
    expect(await ipad.offerPhoto(id, 'back', 'too_slow')).toMatchObject({ status: 'done' });
    expect((await listed())[0].photos).toEqual([
      expect.objectContaining({ camera: 'front', state: 'missing', reason: 'in_use' }),
      expect.objectContaining({ camera: 'back', state: 'missing', reason: 'too_slow' }),
    ]);
  });

  it('takes no photos beyond the limit, but every entry', async () => {
    await start();
    for (let index = 0; index < PIN_TRIES_WITH_PHOTOS_PER_HOUR; index += 1)
      expect((await attempt()).answer).toMatchObject({ photos: true });
    const { id, answer } = await attempt();
    expect(answer).toMatchObject({ status: 'recorded', photos: false });
    expect(await ipad.offerPhoto(id, 'front')).toMatchObject({ status: 'done' });
    expect((await listed()).find(({ operationId }) => operationId === id)?.photos).toEqual([
      expect.objectContaining({ state: 'missing', reason: 'limit_reached' }),
      expect.objectContaining({ state: 'missing', reason: 'limit_reached' }),
    ]);
  });

  it('takes no photos beyond the limit of all iPads together', async () => {
    await start();
    await rig.source.query(
      `INSERT INTO "audit_photo" ("operationId", "camera", "deviceId", "state", "recordedAt")
       SELECT gen_random_uuid(), 'front', $1, 'waiting', now() FROM generate_series(1, $2)`,
      [ipad.id + 1000, ALL_TRIES_WITH_PHOTOS_PER_HOUR],
    );
    expect((await attempt()).answer).toMatchObject({ status: 'recorded', photos: false });
    // Whoever registers made-up iPads must not keep the ones at machines from taking photos.
    const devices = rig.nodes[0].app.get<CompanionDeviceStore>(COMPANION_DEVICE_STORE);
    jest.spyOn(devices, 'findResourcesControlledBy').mockResolvedValueOnce([{ id: 5, name: 'Saw' }]);
    expect((await attempt()).answer).toMatchObject({ photos: true });
    await rig.source.query(`UPDATE "audit_photo" SET "recordedAt" = now() - interval '61 minutes'`);
    expect((await attempt()).answer).toMatchObject({ photos: true });
  });

  it('does not decode a photo larger than an iPad ever sends', async () => {
    await start();
    const { id } = await attempt();
    expect((await rig.upload(await token(id), await madeUpPhoto(2000, 2000))).status).toBe(400);
    expect(await rig.files()).toEqual([]);
  });

  it('waits no longer for photos of an event that comes again after recording was switched off', async () => {
    await start();
    const event = wrongPin({ cameras: BOTH_CAMERAS });
    expect(await ipad.report(event)).toMatchObject({ photos: true });
    await rig.set('enabled', false);
    expect(await ipad.report(event)).toMatchObject({ status: 'ignored' });
    expect((await rig.photos()).map(({ reason }) => reason)).toEqual(['switched_off', 'switched_off']);
  });

  it('keeps the file when it cannot tell whether the database took the photo', async () => {
    await start();
    const { id } = await attempt();
    const store = rig.nodes[0].app.get<AuditPhotoStore>(AUDIT_PHOTO_STORE);
    const original = store.store.bind(store);
    jest.spyOn(store, 'store').mockImplementationOnce(async (...values) => {
      await original(...values);
      throw new Error('connection lost');
    });
    expect((await rig.upload(await token(id), photo)).status).toBe(500);
    expect((await rig.view(`/photos/${id}/front`)).status).toBe(200);
  });

  it.each([
    ['the server', () => rig.set('pin_photos_allowed', false)],
    ['the audit log', () => rig.set('enabled', false)],
    ['this iPad', () => rig.setChoice(ipad.id, false)],
  ])('refuses waiting photos once %s switches them off, and keeps the stored ones', async (_, switchOff) => {
    await start();
    const { id } = await attempt();
    expect((await rig.upload(await token(id), photo)).status).toBe(204);
    const back = await token(id, 'back');
    await switchOff();
    expect((await rig.upload(back, photo)).ok).toBe(false);
    expect(await ipad.offerPhoto(id, 'back')).toMatchObject({ status: 'done' });
    expect(await rig.files()).toHaveLength(1);
    expect((await rig.view(`/photos/${id}/front`)).status).toBe(200);
    expect((await rig.photos()).find(({ camera }) => camera === 'back')).toMatchObject({
      state: 'missing',
      reason: 'switched_off',
    });
  });

  it('says that a photo never arrived, or that its file is gone', async () => {
    await start();
    const { id } = await attempt();
    await rig.upload(await token(id), photo);
    await rig.source.query(`UPDATE "audit_photo" SET "recordedAt" = now() - interval '9 days'`);
    for (const file of await rig.files()) await rm(join(rig.storageRoot, AUDIT_PHOTO_DIRECTORY, file));
    expect((await rig.view(`/photos/${id}/front`)).status).toBe(404);
    expect((await listed())[0].photos).toEqual([
      expect.objectContaining({ camera: 'front', reason: 'file_missing' }),
      expect.objectContaining({ camera: 'back', reason: 'never_arrived' }),
    ]);
  });

  describe('clean-up', () => {
    const cleanUp = () => rig.nodes[0].app.get(AuditPhotoCleanupService).run();

    it('shows nothing past the retention time, and then removes entry, row and file', async () => {
      await start();
      const { id } = await attempt();
      await rig.upload(await token(id), photo);
      await rig.source.query(`ALTER TABLE "audit_log" DISABLE TRIGGER USER`);
      await rig.source.getRepository(AuditLog).update({ operationId: id }, { at: new Date(Date.now() - 31 * 864e5) });
      await rig.source.query(`ALTER TABLE "audit_log" ENABLE TRIGGER USER`);
      expect((await rig.view(`/photos/${id}/front`)).status).toBe(200);
      await rig.set('retention_days', 30);
      expect((await rig.view(`/photos/${id}/front`)).status).toBe(404);

      await rig.source.getRepository(AuditLog).createQueryBuilder().delete().where({ operationId: id }).execute();
      await cleanUp();
      expect(await rig.photos()).toEqual([]);
      expect(await rig.files()).toEqual([]);
    });

    it('removes files nobody knows, but not one that is just arriving', async () => {
      await start();
      const { id } = await attempt();
      await rig.upload(await token(id), photo);
      const [kept] = await rig.files();
      const folder = join(rig.storageRoot, AUDIT_PHOTO_DIRECTORY);
      const names = ['00000000-0000-4000-8000-000000000001.jpg', '00000000-0000-4000-8000-000000000002.jpg'];
      for (const name of names) await writeFile(join(folder, name), 'made up');
      const longAgo = new Date(Date.now() - 2 * 3600_000);
      await utimes(join(folder, names[0]), longAgo, longAgo);
      await utimes(join(folder, kept), longAgo, longAgo);
      await cleanUp();
      expect((await rig.files()).sort()).toEqual([kept, names[1]].sort());
    });

    it('keeps entries and photos of a device that is deleted', async () => {
      await start();
      const { id } = await attempt();
      await rig.upload(await token(id), photo);
      await rig.source.query('DELETE FROM "companion_device" WHERE "id" = $1', [ipad.id]);
      await cleanUp();
      expect((await rig.view(`/photos/${id}/front`)).status).toBe(200);
    });
  });
});

describe('who decides about photos', () => {
  let rig: PinAuditRig;
  afterEach(() => rig.close());

  it('takes the choice of the app only while there is none', async () => {
    rig = await PinAuditRig.create();
    const ipad = await rig.device('ipados');
    ipad.send('COMPANION_PIN_PHOTOS_CHOICE', { photos: false });
    await ipad.answer('COMPANION_PIN_PHOTOS_CHANGED', ({ chosen }) => chosen === false);
    ipad.send('COMPANION_PIN_PHOTOS_CHOICE', { photos: true });
    const event = wrongPin({ cameras: BOTH_CAMERAS });
    expect(await ipad.report(event)).toMatchObject({ photos: false });
    // An app that ignores the answer gets no further.
    expect((await rig.photos()).map(({ reason }) => reason)).toEqual(['switched_off', 'switched_off']);
    expect(await ipad.offerPhoto(event.id, 'front')).toMatchObject({ status: 'done' });
    const changes = await rig.entries('device.pin_photos_updated');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      actorId: null,
      details: { 'before.pinPhotos': 'not_chosen', 'after.pinPhotos': 'no' },
    });
  });

  it('takes no choice of a PC', async () => {
    rig = await PinAuditRig.create();
    const pc = await rig.device('linux');
    pc.send('COMPANION_PIN_PHOTOS_CHOICE', { photos: true });
    await pc.report(wrongPin());
    expect(await rig.entries('device.pin_photos_updated')).toEqual([]);
  });

  it('tells an iPad what changed while it signed in', async () => {
    rig = await PinAuditRig.create();
    const ipad = await rig.device('ipados');
    const settings = rig.nodes[0].app.get(PinPhotoSettingsService);
    const original = settings.forApp.bind(settings);
    jest.spyOn(settings, 'forApp').mockImplementationOnce(async (device) => {
      const told = await original(device);
      await rig.source.query('UPDATE "companion_device" SET "pinPhotos" = true WHERE "id" = $1', [ipad.id]);
      return told;
    });
    const again = await rig.reconnect(ipad, 'ipados');
    await again.answer('COMPANION_PIN_PHOTOS_CHANGED', ({ chosen }) => chosen === true);
  });

  it('changes nothing when another device has the name', async () => {
    rig = await PinAuditRig.create();
    const [one, other] = [await rig.device('ipados'), await rig.device('ipados')];
    await rig.source.query('UPDATE "companion_device" SET "name" = $1 WHERE "id" = $2', ['Taken', other.id]);
    expect((await rig.change(one.id, { name: 'Taken', pinPhotos: true })).status).toBe(409);
    expect(await rig.entries('device.pin_photos_updated')).toEqual([]);
    expect(await (await rig.change(one.id, { name: 'Free', pinPhotos: true })).json()).toMatchObject({
      name: 'Free',
      pinPhotos: true,
    });
    const pc = await rig.device('linux');
    expect((await rig.change(pc.id, { name: 'Not saved', pinPhotos: true })).status).toBe(400);
    expect(await rig.source.query('SELECT "id" FROM "companion_device" WHERE "name" = $1', ['Not saved'])).toEqual([]);
  });

  it('names the person who changes it on the page of the iPad, and tells the open app at once', async () => {
    rig = await PinAuditRig.create(2);
    const ipad = await rig.device('ipados', rig.nodes[1]);
    await rig.setChoice(ipad.id, true);
    await ipad.answer('COMPANION_PIN_PHOTOS_CHANGED', ({ chosen }) => chosen === true);
    expect((await rig.entries('device.pin_photos_updated'))[0]).toMatchObject({
      actorId: 7,
      details: { 'before.pinPhotos': 'not_chosen', 'after.pinPhotos': 'yes' },
    });
  });

  it('tells open apps on every node when a setting of the server changes, and the others at the sign-in', async () => {
    rig = await PinAuditRig.create(2);
    const ipad = await rig.device('ipados', rig.nodes[1]);
    await rig.set('pin_photos_allowed', false);
    await ipad.answer('COMPANION_PIN_PHOTOS_CHANGED', ({ allowed }) => allowed === false);
    await rig.set('pin_photos_notice', false);
    await ipad.answer('COMPANION_PIN_PHOTOS_CHANGED', ({ notice }) => notice === false);
    await rig.set('enabled', false);
    await ipad.answer('COMPANION_PIN_PHOTOS_CHANGED', ({ recorded }) => recorded === false);
    const again = await rig.reconnect(ipad, 'ipados', rig.nodes[1]);
    expect(again.received('COMPANION_AUTHENTICATED')[0]).toMatchObject({
      pinPhotos: { allowed: false, recorded: false, chosen: null, notice: false },
    });
  });
});
