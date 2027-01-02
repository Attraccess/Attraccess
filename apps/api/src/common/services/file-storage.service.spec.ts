import { SERVER_SETTINGS_DEFAULTS } from '../../settings/server-settings';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import { FileStorageService } from './file-storage.service';
import { FileUploadValidationError } from '../errors/file-upload-validation.error';
import { AllowedMimeType } from '../../config/storage.config';
import { FileUpload } from '../types/file-upload.types';
import sharp from 'sharp';
import { jpegUpload } from '../../resources/forms/images/form-images.test-fixture';

jest.mock('fs/promises');
jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomBytes: jest.fn().mockReturnValue({
    toString: jest.fn().mockReturnValue('mockedrandomstring'),
  }),
}));

describe('FileStorageService', () => {
  let service: FileStorageService;
  let configService: jest.Mocked<ConfigService>;

  const mockStorageConfig = {
    cdn: {
      root: '/fake/storage/path',
      serveRoot: '/cdn',
    },
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as AllowedMimeType[],
  };

  const mockConfigService = {
    get: jest.fn().mockImplementation((key) => {
      if (key === 'storage') return mockStorageConfig;
      return undefined;
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    // Mock Date.now() to return a fixed timestamp
    jest.spyOn(Date, 'now').mockReturnValue(1234567890);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FileStorageService,
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<FileStorageService>(FileStorageService);
    configService = module.get(ConfigService) as jest.Mocked<ConfigService>;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should throw error if storage config is not found', async () => {
    configService.get.mockReturnValueOnce(undefined);

    expect(() => {
      new FileStorageService(configService);
    }).toThrow("Storage configuration ('storage') not found. Check ConfigModule setup.");
  });

  describe('onModuleInit', () => {
    it('should create storage directory if it does not exist', async () => {
      (fs.access as jest.Mock).mockRejectedValueOnce(new Error('ENOENT'));

      await service.onModuleInit();

      expect(fs.access).toHaveBeenCalledWith(mockStorageConfig.cdn.root);
      expect(fs.mkdir).toHaveBeenCalledWith(mockStorageConfig.cdn.root, {
        recursive: true,
        mode: 0o755,
      });
    });

    it('should not create storage directory if it already exists', async () => {
      (fs.access as jest.Mock).mockResolvedValueOnce(undefined);

      await service.onModuleInit();

      expect(fs.access).toHaveBeenCalledWith(mockStorageConfig.cdn.root);
      expect(fs.mkdir).not.toHaveBeenCalled();
    });
  });

  describe('saveFile', () => {
    const subDirectory = 'resources/123';
    let jpeg: FileUpload;
    let png: FileUpload;
    let webp: FileUpload;

    const upload = (buffer: Buffer, mimetype: string, originalname = 'x.html'): FileUpload => ({
      fieldname: 'image',
      originalname,
      encoding: '7bit',
      mimetype,
      buffer,
      size: buffer.length,
    });

    /** The bytes the service wrote and the name it wrote them under. */
    const written = () => {
      expect(fs.writeFile).toHaveBeenCalledTimes(1);
      const [filePath, data, options] = (fs.writeFile as jest.Mock).mock.calls[0];
      return { filePath: filePath as string, data: data as Buffer, options };
    };

    beforeAll(async () => {
      jpeg = await jpegUpload({ originalname: 'x.html' });
      png = upload(
        await sharp({ create: { width: 6, height: 4, channels: 4, background: { r: 10, g: 200, b: 30, alpha: 0.25 } } })
          .png({ compressionLevel: 0 })
          .toBuffer(),
        'image/png',
      );
      webp = upload(
        await sharp({ create: { width: 6, height: 4, channels: 3, background: '#123456' } })
          .webp()
          .toBuffer(),
        'image/webp',
      );
    });

    it.each([
      ['jpeg', () => jpeg, '.jpg'],
      ['png', () => png, '.png'],
      ['webp', () => webp, '.webp'],
    ])('re-encodes a %s and names it by the decoded format, not the client name', async (format, file, extension) => {
      const result = await service.saveFile(file(), subDirectory);

      expect(result).toBe(`1234567890_mockedrandomstring${extension}`);
      expect(fs.mkdir).toHaveBeenCalledWith(`/fake/storage/path/${subDirectory}`, { recursive: true, mode: 0o755 });
      const { filePath, data, options } = written();
      expect(filePath).toBe(`/fake/storage/path/${subDirectory}/${result}`);
      expect(options).toEqual({ mode: 0o644 });
      expect(data.equals(file().buffer)).toBe(false);
      expect((await sharp(data).metadata()).format).toBe(format);
    });

    it('keeps nothing of what follows the picture data, such as markup appended to a valid PNG', async () => {
      const marker = '<script>alert(document.domain)</script>';
      const polyglot = Buffer.concat([png.buffer, Buffer.from(marker)]);

      await service.saveFile(upload(polyglot, 'image/png'), subDirectory);

      expect(written().data.includes(Buffer.from(marker))).toBe(false);
    });

    it('keeps the alpha channel of a PNG', async () => {
      await service.saveFile(png, subDirectory);

      const { data } = written();
      const { channels, hasAlpha } = await sharp(data).metadata();
      expect({ channels, hasAlpha }).toEqual({ channels: 4, hasAlpha: true });
      const [, , , alpha] = (await sharp(data).raw().toBuffer()).subarray(0, 4);
      expect(alpha).toBe(64);
    });

    it('drops the metadata and turns the picture upright', async () => {
      // 6x4 stored sideways: EXIF orientation 6 means "rotate 90 degrees clockwise to show".
      const sideways = await sharp({ create: { width: 6, height: 4, channels: 3, background: '#808080' } })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer();

      await service.saveFile(upload(sideways, 'image/jpeg'), subDirectory);

      const meta = await sharp(written().data).metadata();
      expect({ width: meta.width, height: meta.height }).toEqual({ width: 4, height: 6 });
      expect(meta.orientation).toBeUndefined();
      expect(meta.exif).toBeUndefined();
    });

    it.each([
      ['HTML', '<!doctype html><script>alert(document.domain)</script>'],
      ['SVG', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="1" height="1"/></svg>'],
      ['XML', '<?xml version="1.0"?><x:script xmlns:x="http://www.w3.org/1999/xhtml">alert(1)</x:script>'],
    ])('refuses %s declared as image/png and writes nothing', async (_label, text) => {
      await expect(service.saveFile(upload(Buffer.from(text), 'image/png', 'x.png'), subDirectory)).rejects.toThrow(
        FileUploadValidationError,
      );
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('refuses a picture in another format, such as GIF', async () => {
      const gif = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ff0000' } })
        .gif()
        .toBuffer();

      await expect(service.saveFile(upload(gif, 'image/png'), subDirectory)).rejects.toThrow(FileUploadValidationError);
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('refuses a valid picture of more than 16 megapixels', async () => {
      const huge = await sharp({ create: { width: 4001, height: 4000, channels: 3, background: '#ffffff' } })
        .png()
        .toBuffer();

      await expect(service.saveFile(upload(huge, 'image/png'), subDirectory)).rejects.toThrow(
        FileUploadValidationError,
      );
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('refuses a truncated picture', async () => {
      const truncated = jpeg.buffer.subarray(0, jpeg.buffer.length / 2);

      await expect(service.saveFile(upload(truncated, 'image/jpeg'), subDirectory)).rejects.toThrow(
        FileUploadValidationError,
      );
      expect(fs.writeFile).not.toHaveBeenCalled();
    });

    it('should throw error when file exceeds max size', async () => {
      await expect(
        service.saveFile({ ...jpeg, size: SERVER_SETTINGS_DEFAULTS.maxFileSizeBytes + 1 }, subDirectory),
      ).rejects.toThrow(FileUploadValidationError);
    });

    it('should throw error when file type is not allowed', async () => {
      await expect(service.saveFile({ ...jpeg, mimetype: 'application/pdf' }, subDirectory)).rejects.toThrow(
        FileUploadValidationError,
      );
    });
  });

  describe('saveThumbnail', () => {
    const picture = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: '#ffffff' } })
        .png()
        .toBuffer();

    it('takes a 24 megapixel phone photo and stores it small', async () => {
      await service.saveThumbnail(await picture(6000, 4000), 'thumbnails', 256);

      const [, stored] = jest.mocked(fs.writeFile).mock.calls[0];
      expect(await sharp(stored as Buffer).metadata()).toMatchObject({ format: 'webp', width: 256, height: 171 });
    });

    it('refuses a picture of more than 50 megapixels', async () => {
      await expect(service.saveThumbnail(await picture(8001, 6250), 'thumbnails', 256)).rejects.toThrow(
        FileUploadValidationError,
      );
      expect(fs.writeFile).not.toHaveBeenCalled();
    });
  });

  describe('deleteFile', () => {
    it('should delete an existing file', async () => {
      const subDirectory = 'resources/123';
      const filename = 'image.jpg';
      const filePath = `/fake/storage/path/${subDirectory}/${filename}`;

      await service.deleteFile(subDirectory, filename);

      expect(fs.unlink).toHaveBeenCalledWith(filePath);
    });

    it('should not throw error if file does not exist', async () => {
      const error = new Error('ENOENT');
      (error as unknown as { code: string }).code = 'ENOENT';
      (fs.unlink as jest.Mock).mockRejectedValueOnce(error);

      await expect(service.deleteFile('resources/123', 'nonexistent.jpg')).resolves.not.toThrow();
    });

    it('should throw error for other unlink errors', async () => {
      const error = new Error('Some other error');
      (fs.unlink as jest.Mock).mockRejectedValueOnce(error);

      await expect(service.deleteFile('resources/123', 'image.jpg')).rejects.toThrow('Some other error');
    });
  });

  describe('exists', () => {
    const answered = (error: Error | undefined) => {
      const access = fs.access as jest.Mock;
      if (error) access.mockRejectedValueOnce(error);
      else access.mockResolvedValueOnce(undefined);
      return service.exists('resources/123', 'image.jpg');
    };

    it('tells whether the file is there', async () => {
      expect(await answered(undefined)).toBe(true);
      expect(await answered(Object.assign(new Error('gone'), { code: 'ENOENT' }))).toBe(false);
    });

    it('does not call a file lost when the storage cannot be read', async () => {
      await expect(answered(Object.assign(new Error('refused'), { code: 'EACCES' }))).rejects.toThrow('refused');
    });
  });

  describe('getFilePath', () => {
    it('should return the file path if file exists', async () => {
      const subDirectory = 'resources/123';
      const filename = 'image.jpg';
      const expectedPath = `/fake/storage/path/${subDirectory}/${filename}`;

      (fs.access as jest.Mock).mockResolvedValueOnce(undefined);

      const result = await service.getFilePath(subDirectory, filename);

      expect(fs.access).toHaveBeenCalledWith(expectedPath);
      expect(result).toBe(expectedPath);
    });

    it('should throw FileNotFoundError if file does not exist', async () => {
      (fs.access as jest.Mock).mockRejectedValueOnce(new Error('ENOENT'));

      await expect(service.getFilePath('resources/123', 'nonexistent.jpg')).rejects.toThrow('FileNotFoundError');
    });
  });

  describe('containment', () => {
    it.each([
      ['a parent filename', 'resources/123', '../../../attraccess.sqlite'],
      ['an absolute filename', 'resources/123', '/etc/passwd'],
      ['a parent subdirectory', '../outside', 'image.jpg'],
      ['the storage root itself', '.', '.'],
      ['a sibling sharing the root as a prefix', '../path-evil', 'image.jpg'],
    ])('refuses %s', async (_label, subDirectory, filename) => {
      await expect(service.getFilePath(subDirectory, filename)).rejects.toThrow('FileNotFoundError');
      await expect(service.deleteFile(subDirectory, filename)).rejects.toThrow('FileNotFoundError');
      expect(fs.access).not.toHaveBeenCalled();
      expect(fs.unlink).not.toHaveBeenCalled();
    });

    it('refuses to save into a subdirectory outside the storage root', async () => {
      const file = { originalname: 'a.jpg', mimetype: 'image/jpeg', size: 1, buffer: Buffer.from('x') } as FileUpload;

      await expect(service.saveFile(file, '../../outside')).rejects.toThrow('FileNotFoundError');
      expect(fs.mkdir).not.toHaveBeenCalled();
      expect(fs.writeFile).not.toHaveBeenCalled();
    });
  });

  describe('getPublicPath', () => {
    it('should return the public URL for a file', () => {
      const subDirectory = 'resources/123';
      const filename = 'image.jpg';
      const expectedUrl = '/cdn/resources/123/image.jpg';

      const result = service.getPublicPath(subDirectory, filename);

      expect(result).toBe(expectedUrl);
    });
  });
});
