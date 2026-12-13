import sharp from 'sharp';
import { downloadFromPublicInternet } from '../../../../common/net/public-download';
import { DocumentationImagesService, toReaderImage } from './documentation-images.service';

jest.mock('../../../../common/net/public-download', () => ({ downloadFromPublicInternet: jest.fn() }));
const download = downloadFromPublicInternet as jest.Mock;

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } });

describe('documentation pictures', () => {
  beforeEach(() => download.mockReset());
  afterEach(() => jest.useRealTimers());

  it.each(['png', 'webp', 'jpeg'] as const)(
    'turns a %s picture into a baseline JPEG of the reader’s width',
    async (f) => {
      const image = await toReaderImage(await picture(1760, 880).toFormat(f).toBuffer());
      expect(image).toMatchObject({ width: 440, height: 220 });
      await expect(sharp(image.jpeg).metadata()).resolves.toMatchObject({
        format: 'jpeg',
        isProgressive: false,
        channels: 3,
      });
    },
  );

  it('limits the height, and does not enlarge a small picture', async () => {
    expect(await toReaderImage(await picture(1000, 4000).png().toBuffer())).toMatchObject({ width: 165, height: 660 });
    expect(await toReaderImage(await picture(64, 32).png().toBuffer())).toMatchObject({ width: 64, height: 32 });
  });

  it('refuses SVG, animations and what is no picture', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9"/></svg>',
    );
    await expect(toReaderImage(svg)).rejects.toThrow('not a JPEG, PNG or WebP');
    // Two different frames: equal ones are merged into a still picture.
    const frames = Buffer.alloc(8 * 16 * 3, 90).fill(200, 8 * 8 * 3);
    const animated = await sharp(frames, { raw: { width: 8, height: 16, channels: 3, pageHeight: 8 } })
      .webp({ loop: 0 })
      .toBuffer();
    await expect(toReaderImage(animated)).rejects.toThrow('animated');
    await expect(toReaderImage(Buffer.from('<html></html>'))).rejects.toThrow();
  });

  it('fetches a picture once and remembers its size', async () => {
    download.mockResolvedValue(await picture(880, 440).png().toBuffer());
    const service = new DocumentationImagesService();
    expect(service.peek('https://example.test/a.png')).toBeUndefined();
    const [first, second] = await Promise.all([
      service.load('https://example.test/a.png'),
      service.load('https://example.test/a.png'),
    ]);
    expect(first).toBe(second);
    expect(download).toHaveBeenCalledTimes(1);
    expect(service.peek('https://example.test/a.png')).toMatchObject({ width: 440, height: 220 });
  });

  it('answers null for a picture it cannot get and tries again only later', async () => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['nextTick', 'setImmediate'] });
    download.mockRejectedValue(new Error('private address'));
    const service = new DocumentationImagesService();
    await expect(service.load('http://10.0.0.1/a.png')).resolves.toBeNull();
    await expect(service.load('http://10.0.0.1/a.png')).resolves.toBeNull();
    expect(service.peek('http://10.0.0.1/a.png')).toBeNull();
    expect(download).toHaveBeenCalledTimes(1);
    jest.setSystemTime(1_000_000 + 61_000);
    await service.load('http://10.0.0.1/a.png');
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('limits the pixels it unpacks, the download and what one picture takes', async () => {
    const huge = await sharp({ create: { width: 8_000, height: 5_001, channels: 3, background: 'white' } })
      .png()
      .toBuffer();
    await expect(toReaderImage(huge)).rejects.toThrow('pixel limit');

    download.mockRejectedValue(new Error('gone'));
    await new DocumentationImagesService().load('https://example.test/b.png');
    expect(download).toHaveBeenCalledWith('https://example.test/b.png', {
      maxBytes: 8 * 1024 * 1024,
      timeoutMs: 10_000,
      maxRedirects: 3,
    });

    const noise = sharp({
      create: {
        width: 440,
        height: 660,
        channels: 3,
        background: 'gray',
        noise: { type: 'gaussian', mean: 128, sigma: 90 },
      },
    });
    expect((await toReaderImage(await noise.png().toBuffer())).jpeg.length).toBeLessThanOrEqual(160 * 1024);
  });
});
