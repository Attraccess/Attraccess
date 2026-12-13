import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import type { FocusBox } from './crop';
import type { ReaderJpeg } from './reader-jpeg';
import {
  RESOURCE_IMAGE_SPEC_VERSION,
  RESOURCE_IMAGE_VARIANTS,
  ResourceReaderImagesService,
  resourceImageVersion,
} from './resource-reader-images.service';

/** Red square at the left of a grey 800 x 400 picture. */
const picture = (orientation?: number) => {
  const image = sharp({ create: { width: 800, height: 400, channels: 3, background: '#808080' } })
    .composite([
      { input: { create: { width: 160, height: 160, channels: 3, background: '#ff0000' } }, left: 40, top: 120 },
    ])
    .jpeg();
  return (orientation ? image.withMetadata({ orientation }) : image).toBuffer();
};
const LEFT_BOX: FocusBox = { x0: 0.05, y0: 0.3, x1: 0.25, y1: 0.7 };

describe('ResourceReaderImagesService', () => {
  let directory: string;
  let sidecars: Map<string, string>;
  let images: { getImagePath: jest.Mock; readSidecar: jest.Mock; writeSidecar: jest.Mock };
  let focus: { detect: jest.Mock };
  let service: ResourceReaderImagesService;

  const redShare = async (jpeg: Buffer) => {
    const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
    let red = 0;
    for (let i = 0; i < data.length; i += info.channels) if (data[i] > 200 && data[i + 1] < 80) red++;
    return red / (info.width * info.height);
  };

  const make = () => {
    service = new ResourceReaderImagesService(images as never, focus as never);
    jest.spyOn(service['logger'], 'warn').mockImplementation();
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'reader-images-'));
    await writeFile(join(directory, 'a.jpg'), await picture());
    await writeFile(join(directory, 'rotated.jpg'), await picture(6));
    sidecars = new Map();
    images = {
      getImagePath: jest.fn(async (_id: number, filename: string) => join(directory, filename)),
      readSidecar: jest.fn(async (id: number, filename: string) => sidecars.get(`${id}/${filename}`) ?? null),
      writeSidecar: jest.fn(async (id: number, filename: string, content: string) => {
        sidecars.set(`${id}/${filename}`, content);
      }),
    };
    focus = { detect: jest.fn().mockResolvedValue(LEFT_BOX) };
    make();
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it.each(Object.entries(RESOURCE_IMAGE_VARIANTS))(
    'makes the %s variant at its size, as a baseline JPEG',
    async (variant, size) => {
      const image = await service.load(1, 'a.jpg', variant as keyof typeof RESOURCE_IMAGE_VARIANTS);
      expect(image).toMatchObject({ width: size.width, height: size.height });
      expect((image as ReaderJpeg).jpeg.length).toBeLessThanOrEqual(size.maxBytes);
      await expect(sharp((image as ReaderJpeg).jpeg).metadata()).resolves.toMatchObject({
        format: 'jpeg',
        isProgressive: false,
        width: size.width,
        height: size.height,
      });
    },
  );

  it('has the four sizes of the mockups', () => {
    expect(
      Object.fromEntries(Object.entries(RESOURCE_IMAGE_VARIANTS).map(([k, v]) => [k, [v.width, v.height]])),
    ).toEqual({
      thumb: [72, 72],
      badge: [136, 136],
      banner: [480, 190],
      background: [480, 480],
    });
  });

  it('cuts around the focus box, not from the centre', async () => {
    const around = await service.load(1, 'a.jpg', 'thumb');
    focus.detect.mockResolvedValue(null);
    const centre = await new ResourceReaderImagesService(
      {
        ...images,
        readSidecar: jest.fn().mockResolvedValue(null),
        writeSidecar: jest.fn().mockResolvedValue(undefined),
      } as never,
      focus as never,
    ).load(2, 'a.jpg', 'thumb');
    // The square is 160 of the 400 px height: it fills much of the crop around the box, a sliver of the centre one.
    expect(await redShare((around as ReaderJpeg).jpeg)).toBeGreaterThan(0.3);
    expect(await redShare((centre as ReaderJpeg).jpeg)).toBe(0);
  });

  it('applies the box to the upright picture, whatever its EXIF orientation says', async () => {
    // Orientation 6 turns the 800 x 400 picture a quarter clockwise into 400 x 800: the square then fills x 120..280
    // and y 40..200. Cut before turning, the same box would miss the square.
    focus.detect.mockResolvedValue({ x0: 0.3, y0: 0.05, x1: 0.7, y1: 0.25 });
    const image = await service.load(1, 'rotated.jpg', 'thumb');
    expect(image).toMatchObject({ width: 72, height: 72 });
    expect(await redShare((image as ReaderJpeg).jpeg)).toBeGreaterThan(0.5);
  });

  it('finds the focus box once per picture, keeps it next to the original, and reads it back after a restart', async () => {
    await Promise.all(
      (['thumb', 'badge', 'banner', 'background'] as const).map((variant) => service.load(1, 'a.jpg', variant)),
    );
    expect(focus.detect).toHaveBeenCalledTimes(1);
    expect(images.writeSidecar).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sidecars.get('1/a.jpg') as string)).toEqual({ version: 1, box: LEFT_BOX });

    make();
    focus.detect.mockClear();
    await service.load(1, 'a.jpg', 'banner');
    expect(focus.detect).not.toHaveBeenCalled();
  });

  it('keeps "nothing stands out" too, so it is not looked for again', async () => {
    focus.detect.mockResolvedValue(null);
    await service.load(1, 'a.jpg', 'thumb');
    expect(JSON.parse(sidecars.get('1/a.jpg') as string)).toEqual({ version: 1, box: null });
    make();
    focus.detect.mockClear();
    await service.load(1, 'a.jpg', 'badge');
    expect(focus.detect).not.toHaveBeenCalled();
  });

  it('falls back to the centre, stores nothing and fails nothing where the model cannot tell', async () => {
    focus.detect.mockResolvedValue(undefined);
    const image = await service.load(1, 'a.jpg', 'thumb');
    expect(image).toMatchObject({ width: 72, height: 72 });
    expect(await redShare((image as ReaderJpeg).jpeg)).toBe(0);
    expect(images.writeSidecar).not.toHaveBeenCalled();
  });

  it('asks the model once for the variants asked together, and makes centre crops again once it can tell', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      focus.detect.mockResolvedValue(undefined);
      const variants = ['thumb', 'badge', 'banner', 'background'] as const;
      for (const variant of variants) await service.load(1, 'a.jpg', variant);
      // One after the other, as a reader asks: the model's "cannot tell" holds for all four, so their crops agree.
      expect(focus.detect).toHaveBeenCalledTimes(1);
      await service.load(1, 'a.jpg', 'thumb');
      expect(images.getImagePath).toHaveBeenCalledTimes(4);

      focus.detect.mockResolvedValue(LEFT_BOX);
      jest.setSystemTime(Date.now() + 61_000);
      const again = await service.load(1, 'a.jpg', 'thumb');
      expect(focus.detect).toHaveBeenCalledTimes(2);
      expect(await redShare((again as ReaderJpeg).jpeg)).toBeGreaterThan(0.3);
      expect(images.writeSidecar).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('makes one picture at a time, reading its original only when its turn comes', async () => {
    await writeFile(join(directory, 'b.jpg'), await picture());
    let release!: () => void;
    focus.detect.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(LEFT_BOX))));
    const first = service.load(1, 'a.jpg', 'thumb');
    const second = service.load(2, 'b.jpg', 'thumb');
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The second waits for the first without its original in memory.
    expect(images.getImagePath).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(images.getImagePath).toHaveBeenCalledTimes(2);
  });

  it('ignores a stored box that is not ours', async () => {
    sidecars.set('1/a.jpg', '{"version":9,"box":{"x0":0,"y0":0,"x1":1,"y1":1}}');
    await service.load(1, 'a.jpg', 'thumb');
    expect(focus.detect).toHaveBeenCalledTimes(1);
  });

  it('answers null for a picture that is gone or no picture, and tries again after a while', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      await writeFile(join(directory, 'broken.jpg'), 'no picture');
      await expect(service.load(1, 'broken.jpg', 'thumb')).resolves.toBeNull();
      await expect(service.load(1, 'missing.jpg', 'thumb')).resolves.toBeNull();
      focus.detect.mockClear();
      await service.load(1, 'broken.jpg', 'thumb');
      expect(images.getImagePath).toHaveBeenCalledTimes(2);
      jest.setSystemTime(Date.now() + 61_000);
      await service.load(1, 'broken.jpg', 'thumb');
      expect(images.getImagePath).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('reads a stored original from disk once per variant', async () => {
    await service.load(1, 'a.jpg', 'thumb');
    await service.load(1, 'a.jpg', 'thumb');
    expect(images.getImagePath).toHaveBeenCalledTimes(1);
    expect((await readFile(join(directory, 'a.jpg'))).length).toBeGreaterThan(0);
  });
});

describe('resourceImageVersion', () => {
  it('is empty without a picture', () => {
    expect(resourceImageVersion(null)).toBe('');
    expect(resourceImageVersion(undefined)).toBe('');
    expect(resourceImageVersion('')).toBe('');
  });

  it('changes with the file and with the way the pictures are made', () => {
    const version = resourceImageVersion('1700_aaa.jpg');
    expect(version).toMatch(/^[\w-]{8}$/);
    expect(resourceImageVersion('1700_aaa.jpg')).toBe(version);
    expect(resourceImageVersion('1700_aaa.jpg', RESOURCE_IMAGE_SPEC_VERSION)).toBe(version);
    expect(resourceImageVersion('1701_bbb.jpg')).not.toBe(version);
    expect(resourceImageVersion('1700_aaa.jpg', RESOURCE_IMAGE_SPEC_VERSION + 1)).not.toBe(version);
    expect(resourceImageVersion('1700_aaa.jpg', RESOURCE_IMAGE_SPEC_VERSION + 1)).toMatch(/^[\w-]{8}$/);
  });
});
