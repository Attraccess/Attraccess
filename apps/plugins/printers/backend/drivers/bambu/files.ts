// The printer's storage over implicit FTPS. One transfer at a time: the printer allows few connections.
import { createHash } from 'node:crypto';
import { Client, FTPError, type FileInfo } from 'basic-ftp';
import { PrinterError, type PrinterFile } from '../contract';
import type { BambuConfig } from './config';
import { type CertificatePin, checkPin } from './tls';

export const FILE_EXTENSIONS = ['.gcode.3mf', '.3mf', '.gcode'] as const;
/** Where the printer keeps uploads and what Bambu Studio sends. */
const FOLDERS = ['/', '/cache'];

export const printable = (name: string): boolean =>
  FILE_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension));

export const withoutExtension = (name: string): string => {
  const extension = FILE_EXTENSIONS.find((item) => name.toLowerCase().endsWith(item));
  return extension ? name.slice(0, -extension.length) : name;
};

const PLAIN: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
const MAX_STEM = 80;

/** The name with letters every firmware takes in a path. What cannot be written that way is told apart by a number. */
export function storedName(name: string): string {
  const stem = withoutExtension(name);
  const written = stem
    .normalize('NFC')
    .replace(/[äöüÄÖÜß]/g, (letter) => PLAIN[letter])
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, '_');
  const plain = written.replace(/[^\w.-]+/g, '_');
  const mark = createHash('sha256').update(stem).digest('hex').slice(0, 6);
  const isExact = plain === written && plain.length <= MAX_STEM;
  return `${isExact ? plain : `${plain.slice(0, MAX_STEM)}-${mark}`}${name.slice(stem.length)}`;
}

/** A path as `list` gives it: inside one of the folders, a printable name, nothing that leaves them. */
export function checkedPath(path: string): string {
  const match = /^\/(?:cache\/)?([^/\\\r\n\0]+)$/.exec(path);
  if (!match || match[1] === '..' || !printable(match[1])) throw new PrinterError('invalid', 'not a printable file');
  return path;
}

/** Checks the certificate of every data connection, which basic-ftp opens by itself. */
function pinDataConnections(client: Client, pin: CertificatePin): void {
  const context = client.ftp;
  const property = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(context), 'dataSocket') as PropertyDescriptor;
  Object.defineProperty(context, 'dataSocket', {
    get: () => property.get?.call(context),
    set: (socket) => {
      property.set?.call(context, socket);
      socket?.once('secureConnect', () => {
        try {
          checkPin(socket, pin);
        } catch (error) {
          socket.destroy(error as Error);
        }
      });
    },
  });
}

function asPrinterError(error: unknown): PrinterError {
  if (error instanceof PrinterError) return error;
  if (error instanceof FTPError) {
    return new PrinterError(error.code === 530 ? 'auth_failed' : 'rejected', `ftp ${error.code}`);
  }
  const timedOut = error instanceof Error && /timeout/i.test(error.message);
  return new PrinterError(timedOut ? 'timeout' : 'unreachable');
}

export class PrinterStorage {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly open = new Set<Client>();
  private closed = false;

  constructor(
    private readonly config: BambuConfig,
    private readonly pin: () => CertificatePin,
    private readonly timeoutMs: number,
  ) {}

  /** Logs in, does `work` and hangs up. The certificate is checked before the access code is sent. */
  private run<T>(work: (client: Client) => Promise<T>): Promise<T> {
    const task = this.queue.then(async () => {
      if (this.closed) throw new PrinterError('unreachable');
      const client = new Client(this.timeoutMs);
      this.open.add(client);
      try {
        await client.connectImplicitTLS(this.config.host, this.config.ftpPort, { rejectUnauthorized: false });
        const pin = { expected: checkPin(client.ftp.socket as never, this.pin()) };
        pinDataConnections(client, pin);
        await client.login('bblp', this.config.accessCode);
        await client.useDefaultSettings();
        return await work(client);
      } catch (error) {
        throw asPrinterError(error);
      } finally {
        this.open.delete(client);
        client.close();
      }
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  list(): Promise<PrinterFile[]> {
    return this.run(async (client) => {
      const files: PrinterFile[] = [];
      for (const folder of FOLDERS) {
        let entries: FileInfo[];
        try {
          entries = await client.list(folder);
        } catch (error) {
          // A printer that never cached anything has no `/cache`.
          if (folder !== '/' && error instanceof FTPError) continue;
          throw error;
        }
        for (const entry of entries) {
          if (!entry.isFile || !printable(entry.name)) continue;
          files.push({
            path: `${folder === '/' ? '' : folder}/${entry.name}`,
            name: entry.name,
            sizeBytes: entry.size,
            modifiedAt: entry.modifiedAt?.toISOString() ?? null,
          });
        }
      }
      return files;
    });
  }

  async upload(localPath: string, fileName: string): Promise<string> {
    const path = checkedPath(`/${fileName}`);
    await this.run((client) => client.uploadFrom(localPath, path));
    return path;
  }

  async remove(path: string): Promise<void> {
    const checked = checkedPath(path);
    await this.run((client) => client.remove(checked));
  }

  /** Copies a stored file to `localPath`; refused when it is larger than `maxBytes`. */
  async download(path: string, localPath: string, maxBytes: number): Promise<void> {
    const checked = checkedPath(path);
    await this.run(async (client) => {
      if ((await client.size(checked)) > maxBytes) throw new PrinterError('rejected', 'file too large');
      client.trackProgress((info) => {
        if (info.bytes > maxBytes) client.close();
      });
      await client.downloadTo(localPath, checked);
    });
  }

  close(): void {
    this.closed = true;
    for (const client of this.open) client.close();
  }
}
