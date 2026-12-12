import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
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
  afterEach(() => rm(root, { recursive: true, force: true }));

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
});
