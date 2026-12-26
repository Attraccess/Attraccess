// The camera of the A1 and P1 series: log in with 80 bytes, then JPEG frames with a 16 byte header each.
import { type CameraImage, MAX_CAMERA_BYTES } from '../contract';
import { cameraImage } from '../shared/camera';
import type { BambuConfig } from './config';
import { type CertificatePin, openPinnedTls } from './tls';

const HEADER_BYTES = 16;

export function cameraLogin(accessCode: string): Buffer {
  const packet = Buffer.alloc(80);
  packet.writeUInt32LE(0x40, 0);
  packet.writeUInt32LE(0x3000, 4);
  packet.write('bblp', 16, 32, 'ascii');
  packet.write(accessCode, 48, 32, 'ascii');
  return packet;
}

export function cameraFrame(image: Buffer): Buffer {
  const header = Buffer.alloc(HEADER_BYTES);
  header.writeUInt32LE(image.length, 0);
  header.writeUInt32LE(1, 8);
  return Buffer.concat([header, image]);
}

/** The first frame in `data`; `'more'` while it is incomplete, null when the stream is not the expected one. */
export function readFrame(data: Buffer): Buffer | 'more' | null {
  if (data.length < HEADER_BYTES) return 'more';
  const length = data.readUInt32LE(0);
  if (length === 0 || length > MAX_CAMERA_BYTES) return null;
  return data.length < HEADER_BYTES + length ? 'more' : data.subarray(HEADER_BYTES, HEADER_BYTES + length);
}

/** One picture, then the connection is closed. Null when the camera does not give one. */
export async function fetchCameraFrame(
  config: BambuConfig,
  pin: CertificatePin,
  timeoutMs: number,
): Promise<CameraImage | null> {
  const { socket } = await openPinnedTls(config.host, config.cameraPort, pin, timeoutMs);
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const finish = (image: CameraImage | null) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(image);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.on('error', () => finish(null));
    socket.on('close', () => finish(null));
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size < HEADER_BYTES) return;
      const header = chunks[0].length >= HEADER_BYTES ? chunks[0] : Buffer.concat(chunks);
      const length = header.readUInt32LE(0);
      if (length <= MAX_CAMERA_BYTES && size < HEADER_BYTES + length) return;
      const frame = readFrame(Buffer.concat(chunks));
      finish(Buffer.isBuffer(frame) ? cameraImage(frame) : null);
    });
    socket.write(cameraLogin(config.accessCode));
  });
}
