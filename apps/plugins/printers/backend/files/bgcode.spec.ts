import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { cpuSeconds } from '../testing/cpu-time.test-utils';
import { parseBgcode } from './bgcode';

/** One block of Prusa's binary G-code with a CRC the parser skips. */
function block(type: number, data: Buffer, options: { deflate?: boolean; size?: [number, number] } = {}): Buffer {
  const packed = options.deflate ? deflateSync(data) : data;
  const head = Buffer.alloc(options.deflate ? 12 : 8);
  head.writeUInt16LE(type, 0);
  head.writeUInt16LE(options.deflate ? 1 : 0, 2);
  head.writeUInt32LE(data.length, 4);
  if (options.deflate) head.writeUInt32LE(packed.length, 8);
  const params = Buffer.alloc(type === 5 ? 6 : 2);
  if (options.size) {
    params.writeUInt16LE(options.size[0], 2);
    params.writeUInt16LE(options.size[1], 4);
  }
  return Buffer.concat([head, params, packed, Buffer.alloc(4)]);
}

describe('binary G-code', () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'bgcode-'));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  const parse = async (content: Buffer) => {
    const path = join(folder, 'a.bgcode');
    await writeFile(path, content);
    return parseBgcode(path);
  };
  const header = () => {
    const head = Buffer.alloc(10);
    head.write('GCDE');
    head.writeUInt32LE(1, 4);
    head.writeUInt16LE(1, 8);
    return head;
  };

  it('reads material, duration and the largest preview from the metadata blocks', async () => {
    const info = await parse(
      Buffer.concat([
        header(),
        block(5, Buffer.from('small'), { size: [16, 16] }),
        block(5, Buffer.from('large'), { size: [220, 124] }),
        block(2, Buffer.from('filament used [g]=12.5\n')),
        block(4, Buffer.from('estimated printing time (normal mode)=1h 2m\n'), { deflate: true }),
        block(1, Buffer.from('G1 X0')),
      ]),
    );
    expect(info?.plates[0]).toMatchObject({ grams: 12.5, durationSeconds: 3720 });
    expect(info?.plates[0].preview?.toString()).toBe('large');
  });

  it('gives nothing for another or a damaged file', async () => {
    await expect(parse(Buffer.from('G1 X0 ; plain text'))).resolves.toBeNull();
    await expect(parse(Buffer.from('GC'))).resolves.toBeNull();
    await expect(parse(Buffer.concat([header(), block(2, Buffer.from('x')).subarray(0, 9)]))).resolves.toBeNull();
  });

  it('reads nothing behind the first G-code block', async () => {
    const info = await parse(
      Buffer.concat([
        header(),
        block(2, Buffer.from('filament used [g]=12.5\n')),
        block(1, Buffer.from('G1 X0')),
        block(2, Buffer.from('printer_model=MK4\n')),
      ]),
    );
    expect(info).toMatchObject({ printerModel: null, plates: [{ grams: 12.5 }] });
  });

  it('keeps the values when the preview cannot be read', async () => {
    const info = await parse(
      Buffer.concat([
        header(),
        block(2, Buffer.from('filament used [g]=12.5\n')),
        block(5, Buffer.alloc(3 * 1024 * 1024), { deflate: true, size: [300, 300] }),
      ]),
    );
    expect(info?.plates[0]).toMatchObject({ grams: 12.5, preview: null });
  });

  it('unpacks no more than 2 MB of metadata in all', async () => {
    const bomb = block(2, Buffer.alloc(1024 * 1024, '\n'), { deflate: true });
    await expect(parse(Buffer.concat([header(), bomb]))).resolves.not.toBeNull();
    const work = () => expect(parse(Buffer.concat([header(), ...Array(190).fill(bomb)]))).resolves.toBeNull();
    expect(await cpuSeconds(work)).toBeLessThan(5);
  });
});
