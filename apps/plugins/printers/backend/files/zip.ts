// Reads single entries of a ZIP archive with limits, without unpacking it.
import { type Entry, open, type ZipFile } from 'yauzl';

const MAX_ENTRIES = 5000;

export interface ZipLimits {
  /** Largest unpacked size of one entry that is read. */
  maxEntryBytes: number;
  /** Largest unpacked size of everything that is read. */
  maxTotalBytes: number;
}

export class ZipLimitError extends Error {
  constructor() {
    super('archive unpacks to more than is allowed');
  }
}

/** The contents of the entries `wanted` accepts, by name. */
export function readZipEntries(
  path: string,
  wanted: (name: string) => boolean,
  { maxEntryBytes, maxTotalBytes }: ZipLimits,
): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    open(path, { lazyEntries: true, validateEntrySizes: true }, (openError, zip: ZipFile) => {
      if (openError) return reject(openError);
      const found = new Map<string, Buffer>();
      let total = 0;
      let seen = 0;
      const fail = (error: Error) => {
        zip.close();
        reject(error);
      };
      zip.on('error', fail);
      zip.on('end', () => resolve(found));
      zip.on('entry', (entry: Entry) => {
        seen += 1;
        if (seen > MAX_ENTRIES) return fail(new ZipLimitError());
        if (!wanted(entry.fileName)) return zip.readEntry();
        total += entry.uncompressedSize;
        if (entry.uncompressedSize > maxEntryBytes || total > maxTotalBytes) return fail(new ZipLimitError());
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return fail(streamError);
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('error', fail);
          stream.on('end', () => {
            found.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
