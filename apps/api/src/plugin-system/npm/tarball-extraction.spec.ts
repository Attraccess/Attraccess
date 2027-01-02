import { BadRequestException } from '@nestjs/common';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { gzipSync } from 'zlib';
import { extractTarball, MAX_ARCHIVE_ENTRIES, MAX_EXTRACTED_BYTES } from './package-models';

type Entry = { path: string; type?: string; body?: string; linkpath?: string; mode?: number; size?: number };

/** One ustar header and its body, written by hand: archive libraries refuse to produce most of these entries. */
function tarEntry({ path, type = '0', body = '', linkpath = '', mode = 0o644, size }: Entry): Buffer {
  const header = Buffer.alloc(512);
  const octal = (value: number, offset: number, length: number) =>
    header.write(`${value.toString(8).padStart(length - 1, '0')}\0`, offset, length, 'ascii');
  header.write(path, 0, 100);
  octal(mode, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size ?? Buffer.byteLength(body), 124, 12);
  octal(0, 136, 12);
  header.fill(' ', 148, 156);
  header.write(type, 156, 1);
  header.write(linkpath, 157, 100);
  header.write('ustar\u000000', 257, 8);
  octal(
    header.reduce((sum, byte) => sum + byte, 0),
    148,
    7,
  );
  const data = Buffer.alloc(Math.ceil(Buffer.byteLength(body) / 512) * 512);
  data.write(body);
  return Buffer.concat([header, data]);
}

const tarball = (...entries: Entry[]) => gzipSync(Buffer.concat([...entries.map(tarEntry), Buffer.alloc(1024)]));

describe('extractTarball', () => {
  let root: string;
  let destination: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tarball-extraction-'));
    destination = join(root, 'staging');
    mkdirSync(destination);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const rejects = async (archive: Buffer, message?: string) => {
    const error = await extractTarball(archive, destination).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(error).toBeDefined();
    if (message) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as Error).message).toBe(message);
    }
    // Nothing may appear beside the destination.
    expect(readdirSync(root)).toEqual(['staging']);
  };

  it('extracts the files and directories of a package', async () => {
    await extractTarball(
      tarball(
        { path: 'package/', type: '5', mode: 0o755 },
        { path: 'package/package.json', body: '{}' },
        { path: 'package/dist/index.js', body: 'module.exports = {};', mode: 0o4755 },
      ),
      destination,
    );

    expect(readFileSync(join(destination, 'package', 'package.json'), 'utf8')).toBe('{}');
    expect(readFileSync(join(destination, 'package', 'dist', 'index.js'), 'utf8')).toBe('module.exports = {};');
    // setuid is never taken from the archive.
    expect(statSync(join(destination, 'package', 'dist', 'index.js')).mode & 0o7000).toBe(0);
  });

  it.each([
    ['a parent path', { path: 'package/../../escape', body: 'x' }],
    ['an absolute path', { path: '/package/escape', body: 'x' }],
    ['a path outside package/', { path: 'escape', body: 'x' }],
    ['a symbolic link', { path: 'package/link', type: '2', linkpath: '/etc/passwd' }],
    ['a relative symbolic link', { path: 'package/link', type: '2', linkpath: '..' }],
    ['a hard link', { path: 'package/link', type: '1', linkpath: 'package/package.json' }],
  ])('rejects %s', async (_name, entry: Entry) => {
    await rejects(tarball({ path: 'package/package.json', body: '{}' }, entry), 'Tarball contains an unsafe entry');
    expect(existsSync(join(destination, 'package', entry.path.split('/').pop() as string))).toBe(false);
  });

  it.each([
    ['a character device', '3'],
    ['a FIFO', '6'],
  ])('rejects %s', async (_name, type) => {
    await rejects(tarball({ path: 'package/special', type }));
    expect(existsSync(join(destination, 'package', 'special'))).toBe(false);
  });

  it('never writes a GNU sparse file', async () => {
    // tar skips it, some releases silently and others with a warning that strict mode turns into an error.
    await extractTarball(tarball({ path: 'package/special', type: 'S' }), destination).catch(() => undefined);
    expect(existsSync(join(destination, 'package', 'special'))).toBe(false);
  });

  it('has finished writing when it rejects, so the staging directory can be removed', async () => {
    const files = Array.from({ length: 200 }, (_, index) => ({ path: `package/f${index}`, body: 'x'.repeat(4096) }));
    await rejects(tarball(...files, { path: 'package/link', type: '2', linkpath: '..' }));
    // Size and modification time too: a late write into a file that already exists adds no name.
    const written = () => {
      const directory = join(destination, 'package');
      if (!existsSync(directory)) return [];
      return readdirSync(directory).map((name) => {
        const { size, mtimeMs, ctimeMs } = statSync(join(directory, name));
        return { name, size, mtimeMs, ctimeMs };
      });
    };
    const atRejection = written();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(written()).toEqual(atRejection);
  });

  it('extracts nothing after the rejected entry', async () => {
    await rejects(
      tarball({ path: 'package/link', type: '2', linkpath: '..' }, { path: 'package/link/escape', body: 'x' }),
      'Tarball contains an unsafe entry',
    );
    expect(existsSync(join(destination, 'package'))).toBe(false);
  });

  it('rejects more entries than the limit', async () => {
    // The same entry each time: writing thousands of headers would take most of the test.
    const entry = tarEntry({ path: 'package/dist/', type: '5' });
    const entries = Array.from({ length: MAX_ARCHIVE_ENTRIES + 1 }, () => entry);
    await rejects(gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)])), 'Tarball exceeds extraction limits');
  });

  it('rejects a file that would exceed the extracted size limit before writing it', async () => {
    await rejects(
      tarball({ path: 'package/huge', size: MAX_EXTRACTED_BYTES + 1 }),
      'Tarball exceeds extraction limits',
    );
    expect(existsSync(join(destination, 'package', 'huge'))).toBe(false);
  });

  it('rejects bytes that are no archive', async () => {
    await rejects(Buffer.from('not a tarball, '.repeat(100)));
  });

  it('rejects a truncated archive', async () => {
    const archive = tarball({ path: 'package/package.json', body: 'x'.repeat(100_000) });
    await rejects(archive.subarray(0, archive.length - 20));
  });
});
