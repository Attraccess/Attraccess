import { mkdir, readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { PrinterFailure } from '../control/failure';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import type { FileRow } from '../storage';

const GCODE = '; filament used [g] = 12.5\nG1 X0\n';
const MB = 1024 * 1024;

describe('uploaded files', () => {
  let rig: PrinterRig;
  let id: number;

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id } = await rig.addPrinter());
  });
  afterEach(() => rig.stop());

  const save = async (userId: number, body: Readable = Readable.from([Buffer.from(GCODE)]), name = 'a.gcode') =>
    rig.files.save(await rig.admin.require(id), userId, name, body);
  const onDisk = async () => (await readdir(rig.files.folder)).sort();
  const row = (patch: Partial<FileRow>) =>
    rig.store.tables.files.insert({
      printerId: id,
      userId: 7,
      name: 'a.gcode',
      storedName: crypto.randomUUID(),
      sizeBytes: 1,
      plates: [],
      ...patch,
    });
  const refused = (code: string) => expect.objectContaining({ code });

  it.each<[string, string, () => Readable, string | undefined]>([
    ['an empty file', 'file_empty', () => Readable.from([]), undefined],
    ['a broken 3MF', 'file_unreadable', () => Readable.from([Buffer.from('PK')]), 'a.3mf'],
    ['a type it cannot print', 'file_type', () => Readable.from([Buffer.from(GCODE)]), 'a.stl'],
    ['a file over the limit', 'file_too_large', () => Readable.from([Buffer.alloc(MB), Buffer.alloc(1)]), undefined],
  ])('leaves nothing on disk of %s', async (_name, code, body, name) => {
    await rig.store.saveSettings({ retentionDays: null, maxUploadMb: 1 });
    await expect(save(7, body(), name)).rejects.toEqual(refused(code));
    await expect(onDisk()).resolves.toEqual([]);
  });

  it('leaves nothing on disk when the upload breaks off or cannot be stored', async () => {
    const broken = Readable.from(
      (async function* () {
        yield Buffer.from(GCODE);
        throw new Error('gone');
      })(),
    );
    await expect(save(7, broken)).rejects.toThrow('gone');
    const insert = jest.spyOn(rig.store.tables.files, 'insert').mockRejectedValueOnce(new Error('database'));
    await expect(save(7)).rejects.toThrow('database');
    expect(insert).toHaveBeenCalled();
    await expect(onDisk()).resolves.toEqual([]);
  });

  it('takes one upload at a time from each person, also after one that failed', async () => {
    const slow = new Readable({ read: () => undefined });
    slow.push(GCODE);
    const first = save(7, slow);
    await new Promise((resolve) => setImmediate(resolve));
    await expect(save(7)).rejects.toEqual(refused('upload_running'));
    await expect(save(8)).resolves.toMatchObject({ userId: 8 });
    slow.destroy(new Error('gone'));
    await expect(first).rejects.toThrow('gone');
    await expect(save(7)).resolves.toMatchObject({ userId: 7 });
  });

  it('keeps at most 100 files per person over all printers', async () => {
    for (let count = 0; count < 99; count += 1) await row({});
    await save(7);
    await expect(save(7)).rejects.toEqual(refused('too_many_files'));
    await expect(save(8)).resolves.toBeDefined();
  });

  it('counts again when the upload has arrived', async () => {
    for (let count = 0; count < 99; count += 1) await row({});
    const slow = new Readable({ read: () => undefined });
    slow.push(GCODE);
    const upload = save(7, slow);
    while ((await onDisk()).length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    await row({});
    slow.push(null);
    await expect(upload).rejects.toEqual(refused('too_many_files'));
    await expect(onDisk()).resolves.toEqual([]);
  });

  it('keeps at most ten times the upload limit per person', async () => {
    await rig.store.saveSettings({ retentionDays: null, maxUploadMb: 1 });
    await row({ sizeBytes: 10 * MB - GCODE.length });
    await row({ sizeBytes: 5 * MB, userId: 8 });
    await save(7);
    await expect(save(7)).rejects.toEqual(refused('too_many_files'));
    await expect(save(8)).resolves.toBeDefined();
  });

  describe('cleaning up', () => {
    const DAY_AND_MORE = 25 * 3_600_000;
    const put = async (name: string, ageMs: number) => {
      const path = join(rig.files.folder, name);
      await writeFile(path, 'x');
      const at = new Date(Date.now() - ageMs);
      await utimes(path, at, at);
      return name;
    };

    it('deletes old files that no row names, and nothing else', async () => {
      const kept = await save(7);
      await put(kept.storedName, DAY_AND_MORE);
      await put(`${kept.storedName}.1.preview`, DAY_AND_MORE);
      const [stray, part, fresh] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
      await put(stray, DAY_AND_MORE);
      await put(`${stray}.12.preview`, DAY_AND_MORE);
      await put(`${part}.part`, DAY_AND_MORE);
      await put(fresh, 23 * 3_600_000);
      await put(`${fresh}.part`, 0);
      await put('README', DAY_AND_MORE);
      await rig.files.removeOrphans();
      await expect(onDisk()).resolves.toEqual(
        [kept.storedName, `${kept.storedName}.1.preview`, fresh, `${fresh}.part`, 'README'].sort(),
      );
    });

    it('has nothing to do before the first upload', async () => {
      rig.files.folder = join(rig.files.folder, 'missing');
      await expect(rig.files.removeOrphans()).resolves.toBeUndefined();
      await mkdir(rig.files.folder);
    });

    it('deletes the files of people who no longer exist', async () => {
      const [gone, kept] = [await save(7), await save(8)];
      const names = jest.spyOn(rig.context.hostData.users, 'getDisplayNames');
      names.mockResolvedValueOnce(new Map([[8, 'user8']]));
      await rig.files.removeOrphans();
      await expect(rig.store.tables.files.get(gone.id)).resolves.toBeNull();
      await expect(rig.store.tables.files.get(kept.id)).resolves.toBeDefined();
      await expect(onDisk()).resolves.toEqual([kept.storedName]);
    });

    it('keeps everything when the people cannot be looked up', async () => {
      await save(7);
      const names = jest.spyOn(rig.context.hostData.users, 'getDisplayNames');
      names.mockRejectedValueOnce(new Error('database'));
      await rig.files.removeOrphans();
      names.mockResolvedValueOnce(new Map());
      await rig.files.removeOrphans();
      await expect(rig.files.list(await rig.admin.require(id), 7)).resolves.toHaveLength(1);
    });

    it('removes them also when not one of the people with files is left', async () => {
      await save(7);
      rig.host.managers.add(1);
      jest
        .spyOn(rig.context.hostData.users, 'getDisplayNames')
        .mockImplementation(
          async (ids) => new Map(ids.filter((userId) => userId === 1).map((userId) => [userId, 'boss'])),
        );
      await rig.files.removeOrphans();
      await expect(rig.files.list(await rig.admin.require(id), 7)).resolves.toEqual([]);
    });
  });

  it('goes with the printer', async () => {
    await save(7);
    await rig.admin.remove(actor(1), id);
    await expect(onDisk()).resolves.toEqual([]);
  });

  it('gives a file only to its owner and to managers', async () => {
    const file = await save(7);
    const printer = await rig.admin.require(id);
    await expect(rig.files.get(printer, file.id, 7)).resolves.toMatchObject({ file: { id: file.id } });
    await expect(rig.files.get(printer, file.id, null)).resolves.toMatchObject({ file: { id: file.id } });
    await expect(rig.files.get(printer, file.id, 8)).rejects.toThrow(PrinterFailure);
    await expect(rig.files.get({ ...printer, id: id + 1 }, file.id, null)).rejects.toThrow(PrinterFailure);
  });

  it('is gone once it was taken from its last printer, also when two people do so at once', async () => {
    const other = await rig.addPrinter('second.local', 2);
    const file = await save(7);
    await rig.files.setPrinters(file, [id, other.id]);
    await Promise.all([rig.files.removeFrom(file, id), rig.files.removeFrom(file, other.id)]);
    await expect(rig.store.tables.files.get(file.id)).resolves.toBeNull();
    await expect(onDisk()).resolves.toEqual([]);
    // Deleted meanwhile: nothing left to do.
    await expect(rig.files.removeFrom(file, id)).resolves.toBeUndefined();
  });

  it('stays with the printer it is still on', async () => {
    const other = await rig.addPrinter('second.local', 2);
    const file = await save(7);
    await rig.files.setPrinters(file, [id, other.id]);
    await rig.files.removeFrom(file, id);
    await expect(rig.store.tables.files.get(file.id)).resolves.toMatchObject({ printerId: other.id });
    await expect(rig.files.printersOf(file.id)).resolves.toEqual([other.id]);
  });
});
