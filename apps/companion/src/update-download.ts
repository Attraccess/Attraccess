import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import { pipeline, Transform } from 'stream';
import type { ReleaseFile } from './update-signature';

const STALL_TIMEOUT_MS = 120_000;

/** An update that must not be installed; the message says why and goes to the log. */
export class RefusedUpdate extends Error {}

/** Downloads at most `maxBytes` into the new file `dest`. Redirects are not followed. */
export function downloadFile(
  url: URL,
  dest: string,
  maxBytes: number,
  stallTimeoutMs = STALL_TIMEOUT_MS,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.get(url, (res) => {
      if (res.statusCode !== 200) {
        req.destroy();
        const message = `Download failed: HTTP ${res.statusCode ?? 'unknown'}`;
        const redirected = res.statusCode !== undefined && res.statusCode >= 300 && res.statusCode < 400;
        return reject(redirected ? new RefusedUpdate(message) : new Error(message));
      }
      let received = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          received += chunk.length;
          if (received > maxBytes) done(new RefusedUpdate(`download is larger than the signed ${maxBytes} bytes`));
          else done(null, chunk);
        },
      });
      pipeline(res, limit, fs.createWriteStream(dest, { flags: 'wx' }), (err) => (err ? reject(err) : resolve()));
    });
    req.on('error', reject);
    // Without a listener, Node closes the socket of a 101 answer and reports neither a response nor an error.
    req.on('upgrade', (_res, socket) => {
      socket.destroy();
      reject(new Error('Download failed: HTTP 101'));
    });
    req.setTimeout(stallTimeoutMs, () => req.destroy(new Error('Download timed out')));
  });
}

export function computeSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    fs.createReadStream(filePath)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });
}

export async function verifyDownload(filePath: string, file: ReleaseFile): Promise<void> {
  const { size } = await fs.promises.stat(filePath);
  if (size !== file.size) throw new RefusedUpdate(`download has ${size} bytes, signed are ${file.size}`);
  if ((await computeSha256(filePath)) !== file.sha256) {
    throw new RefusedUpdate('download does not match the signed checksum');
  }
}
