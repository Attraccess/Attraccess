import { promises as fsPromises } from 'fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';
import { FileStorageService } from '../common/services/file-storage.service';
import { ResourceImageService } from './resourceImage.service';

/** The small file kept next to an image (ATT-1574), on a real folder. */
describe('ResourceImageService: the focus file next to the original', () => {
  let root: string;
  let service: ResourceImageService;
  const original = (...parts: string[]) => join(root, 'resources', '5', 'original', ...parts);

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'resource-image-'));
    await mkdir(original(), { recursive: true });
    await writeFile(original('a.jpg'), 'picture');
    const config = new ConfigService({
      storage: { cdn: { root, serveRoot: '/cdn' }, maxFileSize: 1_000_000, allowedMimeTypes: ['image/jpeg'] },
    });
    service = new ResourceImageService(new FileStorageService(config), config);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('has none until one is written, and writes it whole', async () => {
    await expect(service.readSidecar(5, 'a.jpg')).resolves.toBeNull();
    await service.writeSidecar(5, 'a.jpg', '{"version":1,"box":null}');
    await expect(service.readSidecar(5, 'a.jpg')).resolves.toBe('{"version":1,"box":null}');
    await expect(readFile(original('a.jpg.focus.json'), 'utf8')).resolves.toBe('{"version":1,"box":null}');
  });

  it('is removed with the image', async () => {
    await service.writeSidecar(5, 'a.jpg', '{}');
    await service.deleteImage(5, 'a.jpg');
    await expect(readFile(original('a.jpg'))).rejects.toThrow();
    await expect(readFile(original('a.jpg.focus.json'))).rejects.toThrow();
  });

  it('writes none for an image that is gone, and deleting one without a file is fine', async () => {
    await expect(service.writeSidecar(5, 'gone.jpg', '{}')).rejects.toThrow();
    await expect(service.deleteImage(5, 'a.jpg')).resolves.toBeUndefined();
  });

  it('removes the image even when its focus file cannot be removed, and only warns', async () => {
    // A folder in the focus file's place: unlinking it fails with something other than "not found".
    await mkdir(original('a.jpg.focus.json', 'stuck'), { recursive: true });
    const warn = jest.spyOn(service['logger'], 'warn').mockImplementation();
    await expect(service.deleteImage(5, 'a.jpg')).resolves.toBeUndefined();
    await expect(readFile(original('a.jpg'))).rejects.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('a.jpg'));
  });

  it('writes through a temporary file whose name no other server shares', async () => {
    const rename = jest.spyOn(fsPromises, 'rename');
    await service.writeSidecar(5, 'a.jpg', '{}');
    await service.writeSidecar(5, 'a.jpg', '{}');
    const [first, second] = rename.mock.calls.map(([from]) => String(from));
    expect(first).toMatch(/a\.jpg\.focus\.json\.[0-9a-f-]{36}\.tmp$/);
    expect(first).not.toContain(`.${process.pid}.`);
    expect(second).not.toBe(first);
    expect(await readdir(original())).toEqual(['a.jpg', 'a.jpg.focus.json']);
  });

  it('leaves no temporary file behind when the write fails', async () => {
    await mkdir(original('a.jpg.focus.json', 'stuck'), { recursive: true });
    await expect(service.writeSidecar(5, 'a.jpg', '{}')).rejects.toThrow();
    expect((await readdir(original())).sort()).toEqual(['a.jpg', 'a.jpg.focus.json']);
  });

  it('removes a focus file whose image was removed or replaced while it was written', async () => {
    const realRename = fsPromises.rename;
    jest.spyOn(fsPromises, 'rename').mockImplementationOnce(async (from, to) => {
      await service.deleteImage(5, 'a.jpg');
      return realRename(from, to);
    });
    await expect(service.writeSidecar(5, 'a.jpg', '{}')).rejects.toThrow('was removed');
    expect(await readdir(original())).toEqual([]);
  });
});
