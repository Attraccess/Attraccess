// Prusa's binary G-code: the metadata and thumbnail blocks, which stand before the G-code.
import { open, type FileHandle } from 'node:fs/promises';
import { promisify } from 'node:util';
import { inflate } from 'node:zlib';
import { parseGcodeText } from './gcode';
import { MAX_PREVIEW_BYTES } from './limits';
import type { SlicedFileInfo } from './sliced-file';

const inflateAsync = promisify(inflate);

/** All metadata of a file together, unpacked; slicers write some 50 KB. */
const MAX_METADATA_BYTES = 2 * 1024 * 1024;
const MAX_BLOCKS = 200;
const GCODE_BLOCK = 1;
const THUMBNAIL_BLOCK = 5;

interface Block {
  position: number;
  bytes: number;
  /** 0: stored, 1: deflate; the others only occur in G-code blocks. */
  compression: number;
}

async function read(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error('truncated');
  return buffer;
}

/** The unpacked content of a block; throws when it is larger than `max`. */
async function contentOf(handle: FileHandle, block: Block, max: number): Promise<Buffer> {
  if (block.bytes > max) throw new Error('too large');
  const data = await read(handle, block.bytes, block.position);
  return block.compression === 1 ? inflateAsync(data, { maxOutputLength: Math.max(1, max) }) : data;
}

/** Null when the file is no binary G-code, is damaged or unpacks to more than is allowed. */
export async function parseBgcode(path: string): Promise<SlicedFileInfo | null> {
  const handle = await open(path, 'r');
  try {
    const header = await read(handle, 10, 0);
    if (header.toString('ascii', 0, 4) !== 'GCDE') return null;
    const checksumBytes = header.readUInt16LE(8) === 1 ? 4 : 0;
    const { size } = await handle.stat();
    let position = 10;
    let metadataBytes = 0;
    const metadata: string[] = [];
    let preview: (Block & { area: number }) | null = null;
    for (let count = 0; position + 8 <= size && count < MAX_BLOCKS; count += 1) {
      const start = await read(handle, 8, position);
      const type = start.readUInt16LE(0);
      if (type === GCODE_BLOCK) break;
      const compression = start.readUInt16LE(2);
      let bytes = start.readUInt32LE(4);
      position += 8;
      if (compression !== 0) {
        bytes = (await read(handle, 4, position)).readUInt32LE(0);
        position += 4;
      }
      const paramBytes = type === THUMBNAIL_BLOCK ? 6 : 2;
      const params = await read(handle, paramBytes, position);
      position += paramBytes;
      const block = { position, bytes, compression };
      if (compression <= 1) {
        if (type === THUMBNAIL_BLOCK) {
          const area = params.readUInt16LE(2) * params.readUInt16LE(4);
          // Format 2 is QOI, which browsers cannot show.
          if (params.readUInt16LE(0) < 2 && bytes <= MAX_PREVIEW_BYTES && (!preview || area > preview.area))
            preview = { ...block, area };
        } else {
          const data = await contentOf(handle, block, MAX_METADATA_BYTES - metadataBytes);
          metadataBytes += data.length;
          metadata.push(data.toString('utf8'));
        }
      }
      position += bytes + checksumBytes;
    }
    const info = parseGcodeText(metadata.join('\n'), false);
    // A picture that cannot be read does not cost the other values.
    if (preview) info.plates[0].preview = await contentOf(handle, preview, MAX_PREVIEW_BYTES).catch(() => null);
    return info;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}
