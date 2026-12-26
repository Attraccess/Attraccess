// The body of a slice request: 4 bytes length of the JSON header, the header, then the plate as a 3MF.
import type { SliceHeader } from './types';

export const MAX_HEADER_BYTES = 4 * 1024 * 1024;
export const FRAME_PREFIX_BYTES = 4;

export function encodeSliceRequest(header: SliceHeader, plate: Buffer): Buffer {
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const length = Buffer.alloc(FRAME_PREFIX_BYTES);
  length.writeUInt32BE(json.length);
  return Buffer.concat([length, json, plate]);
}

/**
 * The length of the JSON header, read from the first bytes of a body of `size` bytes. Null when the body is not framed
 * as `encodeSliceRequest` writes it. The sidecar checks a body on disk with it, `decodeSliceRequest` one in memory.
 */
export function frameHeaderBytes(prefix: Buffer, size: number): number | null {
  if (prefix.length < FRAME_PREFIX_BYTES) return null;
  const length = prefix.readUInt32BE(0);
  return length <= MAX_HEADER_BYTES && FRAME_PREFIX_BYTES + length < size ? length : null;
}

/** The header itself, or null when it is not JSON. */
export function parseFrameHeader(json: Buffer): SliceHeader | null {
  try {
    return JSON.parse(json.toString('utf8')) as SliceHeader;
  } catch {
    return null;
  }
}

/** Null when the body is not framed as `encodeSliceRequest` writes it. */
export function decodeSliceRequest(body: Buffer): { header: SliceHeader; plate: Buffer } | null {
  const length = frameHeaderBytes(body, body.length);
  if (length === null) return null;
  const plateAt = FRAME_PREFIX_BYTES + length;
  const header = parseFrameHeader(body.subarray(FRAME_PREFIX_BYTES, plateAt));
  return header && { header, plate: body.subarray(plateAt) };
}
