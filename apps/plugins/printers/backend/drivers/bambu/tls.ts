// TLS against a printer. Its certificate is not signed by any authority we know, so the fingerprint is compared by
// hand, before anything secret is sent.
import { connect, type TLSSocket } from 'node:tls';
import { PrinterError } from '../contract';

export class CertificateChangedError extends PrinterError {
  constructor(readonly fingerprint: string) {
    super('rejected', 'certificate_changed');
  }
}

/** What the fingerprint must be: null accepts any (only while nothing is pinned yet). */
export interface CertificatePin {
  expected: string | null;
}

export const fingerprintOf = (socket: TLSSocket): string => socket.getPeerCertificate()?.fingerprint256 ?? '';

export function checkPin(socket: TLSSocket, pin: CertificatePin): string {
  const fingerprint = fingerprintOf(socket);
  // A resumed session may not show the certificate again; only the owner of the session's keys can resume it.
  if (!fingerprint && socket.isSessionReused()) return pin.expected ?? '';
  if (!fingerprint || (pin.expected && fingerprint !== pin.expected.toUpperCase())) {
    throw new CertificateChangedError(fingerprint);
  }
  return fingerprint;
}

/** A connection whose certificate already passed the pin. Nothing was written to it. */
export function openPinnedTls(
  host: string,
  port: number,
  pin: CertificatePin,
  timeoutMs: number,
): Promise<{ socket: TLSSocket; fingerprint: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port, rejectUnauthorized: false });
    const fail = (error: Error) => {
      clearTimeout(timer);
      socket.destroy();
      reject(error instanceof PrinterError ? error : new PrinterError('unreachable'));
    };
    const timer = setTimeout(() => fail(new PrinterError('timeout')), timeoutMs);
    socket.on('error', fail);
    socket.once('secureConnect', () => {
      try {
        const fingerprint = checkPin(socket, pin);
        clearTimeout(timer);
        socket.removeListener('error', fail);
        socket.on('error', () => undefined);
        resolve({ socket, fingerprint });
      } catch (error) {
        fail(error as Error);
      }
    });
  });
}
