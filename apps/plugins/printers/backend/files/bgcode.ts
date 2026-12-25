// Prusa's binary G-code: the metadata and thumbnail blocks. Compressed G-code blocks are skipped without reading.
import { open, type FileHandle } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { parseGcodeText } from './gcode';
import type { SlicedFileInfo } from './sliced-file';

const MAX_BLOCK_BYTES = 2 * 1024 * 1024;
const MAX_BLOCKS = 200;
const GCODE_BLOCK = 1;
const THUMBNAIL_BLOCK = 5;

async function read(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error('truncated');
  return buffer;
}

/** Null when the file is no binary G-code or is damaged. */
export async function parseBgcode(path: string): Promise<SlicedFileInfo | null> {
  const handle = await open(path, 'r');
  try {
    const header = await read(handle, 10, 0);
    if (header.toString('ascii', 0, 4) !== 'GCDE') return null;
    const checksumBytes = header.readUInt16LE(8) === 1 ? 4 : 0;
    const { size } = await handle.stat();
    let position = 10;
    let text = '';
    let preview: { area: number; data: Buffer } | null = null;
    for (let count = 0; position + 8 <= size && count < MAX_BLOCKS; count += 1) {
      const start = await read(handle, 8, position);
      const type = start.readUInt16LE(0);
      const compression = start.readUInt16LE(2);
      let dataBytes = start.readUInt32LE(4);
      position += 8;
      if (compression !== 0) {
        dataBytes = (await read(handle, 4, position)).readUInt32LE(0);
        position += 4;
      }
      const paramBytes = type === THUMBNAIL_BLOCK ? 6 : 2;
      const params = await read(handle, paramBytes, position);
      position += paramBytes;
      if (type !== GCODE_BLOCK && dataBytes <= MAX_BLOCK_BYTES && compression <= 1) {
        let data = await read(handle, dataBytes, position);
        if (compression === 1) data = inflateSync(data, { maxOutputLength: MAX_BLOCK_BYTES });
        if (type === THUMBNAIL_BLOCK) {
          const area = params.readUInt16LE(2) * params.readUInt16LE(4);
          // Format 2 is QOI, which browsers cannot show.
          if (params.readUInt16LE(0) < 2 && (!preview || area > preview.area)) preview = { area, data };
        } else {
          text += `${data.toString('utf8').replace(/^/gm, '; ')}\n`;
        }
      }
      position += dataBytes + checksumBytes;
    }
    const info = parseGcodeText(text);
    info.plates[0].preview = preview?.data ?? null;
    return info;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}
