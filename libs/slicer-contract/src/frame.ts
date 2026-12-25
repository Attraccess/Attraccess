// The body of a slice request: 4 bytes length of the JSON header, the header, then the plate as a 3MF.
import type { SliceHeader } from './types';

export const MAX_HEADER_BYTES = 4 * 1024 * 1024;

export function encodeSliceRequest(header: SliceHeader, plate: Buffer): Buffer {
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  return Buffer.concat([length, json, plate]);
}

/** Null when the body is not framed as `encodeSliceRequest` writes it. */
export function decodeSliceRequest(body: Buffer): { header: SliceHeader; plate: Buffer } | null {
  if (body.length < 4) return null;
  const length = body.readUInt32BE(0);
  if (length > MAX_HEADER_BYTES || length + 4 >= body.length) return null;
  try {
    const header = JSON.parse(body.subarray(4, 4 + length).toString('utf8')) as SliceHeader;
    return { header, plate: body.subarray(4 + length) };
  } catch {
    return null;
  }
}
