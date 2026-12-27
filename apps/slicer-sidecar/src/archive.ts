// Reading the plate that comes in and the file OrcaSlicer wrote, without unpacking them.
import type { SliceLimits } from '@attraccess/slicer-contract';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { type Entry, open, type ZipFile } from 'yauzl';
import { ApiError } from './api-error';

const MAX_ENTRIES = 5000;

function openZip(path: string): Promise<ZipFile> {
  return new Promise((resolve, reject) =>
    open(path, { lazyEntries: true, validateEntrySizes: true, autoClose: false }, (error, zip) =>
      error ? reject(error) : resolve(zip),
    ),
  );
}

const streamOf = (zip: ZipFile, entry: Entry): Promise<Readable> =>
  new Promise((resolve, reject) =>
    zip.openReadStream(entry, (error, stream) => (error ? reject(error) : resolve(stream))),
  );

/** Calls `visit` for every entry, one after the other. */
function eachEntry(zip: ZipFile, visit: (entry: Entry) => Promise<boolean | void>): Promise<void> {
  return new Promise((resolve, reject) => {
    let seen = 0;
    zip.on('error', reject);
    zip.on('end', () => resolve());
    zip.on('entry', (entry: Entry) => {
      seen += 1;
      if (seen > MAX_ENTRIES) return reject(new ApiError('too_large', 'The archive has too many files.'));
      visit(entry).then((stop) => (stop ? resolve() : zip.readEntry()), reject);
    });
    zip.readEntry();
  });
}

/** Refuses a plate that unpacks to more than allowed or has more triangles than allowed. */
export async function checkPlate(path: string, limits: SliceLimits): Promise<void> {
  const zip = await openZip(path).catch(() => {
    throw new ApiError('bad_request', 'The plate is not a 3MF.');
  });
  try {
    let unpacked = 0;
    let triangles = 0;
    let models = 0;
    await eachEntry(zip, async (entry) => {
      // yauzl checks the declared size against what is actually read.
      unpacked += entry.uncompressedSize;
      if (unpacked > limits.maxUnpackedBytes) throw new ApiError('too_large', 'The plate unpacks to too much data.');
      if (!entry.fileName.toLowerCase().endsWith('.model')) return;
      models += 1;
      let tail = '';
      for await (const chunk of await streamOf(zip, entry)) {
        const text = tail + (chunk as Buffer).toString('latin1');
        triangles += text.split('<triangle ').length - 1;
        // A tag cut in two by the chunk border is counted with the next chunk, never twice.
        tail = text.slice(-('<triangle '.length - 1));
        if (triangles > limits.maxTriangles) throw new ApiError('too_complex', 'The plate has too many triangles.');
      }
    });
    if (models === 0) throw new ApiError('bad_request', 'The plate holds no model.');
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('bad_request', 'The plate cannot be read.');
  } finally {
    zip.close();
  }
}

/** Writes one entry to `target`; false when the archive has no such entry. */
export async function extractEntry(path: string, name: string, target: string): Promise<boolean> {
  const zip = await openZip(path);
  let found = false;
  try {
    await eachEntry(zip, async (entry) => {
      if (entry.fileName !== name) return false;
      await pipeline(await streamOf(zip, entry), createWriteStream(target));
      found = true;
      return true;
    });
  } finally {
    zip.close();
  }
  return found;
}

/** A small text entry, or null. */
export async function readEntry(path: string, name: string, maxBytes: number): Promise<string | null> {
  const zip = await openZip(path);
  let text: string | null = null;
  try {
    await eachEntry(zip, async (entry) => {
      if (entry.fileName !== name || entry.uncompressedSize > maxBytes) return false;
      const chunks: Buffer[] = [];
      for await (const chunk of await streamOf(zip, entry)) chunks.push(chunk as Buffer);
      text = Buffer.concat(chunks).toString('utf8');
      return true;
    });
  } finally {
    zip.close();
  }
  return text;
}
