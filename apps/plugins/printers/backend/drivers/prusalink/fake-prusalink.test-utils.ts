// A PrusaLink that lives in the test process: the v1 API of the OpenAPI spec behind digest authentication.
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PrinterState } from '../contract';
import type { FakeJob, FakePrinter } from '../testing/fake-printer';
import { md5 } from './digest';

export const PASSWORD = 'pr1nter-Passw0rd';
export const SERIAL = 'CZPX4720X004XC34242';
export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const REALM = 'Printer API';

export interface FakeOptions {
  /** `legacy`: no `qop`, no `opaque`, odd quoting. */
  digest?: 'rfc' | 'legacy';
  apiKey?: string;
  camera?: boolean;
}

interface StoredFile {
  short: string;
  data: Buffer;
  meta: Record<string, unknown>;
}

export interface RecordedRequest {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  status: number;
}

export class FakePrusaLink implements FakePrinter {
  readonly serial = SERIAL;
  readonly requests: RecordedRequest[] = [];
  /** Answers every request with this redirect target. */
  redirectTo: string | null = null;
  /** The raw printer state, for states the driver suite does not reach. */
  raw = 'IDLE';
  message: string | null = null;
  job: { id: number; name: string; progress: number } | null = null;
  private nonce = randomBytes(12).toString('hex');
  private nextJob = 1;
  private readonly stored = new Map<string, StoredFile>();
  private server: Server | null = null;
  private port = 0;

  constructor(private readonly options: FakeOptions = {}) {}

  get config() {
    return {
      host: '127.0.0.1',
      port: this.port,
      options: {},
      secrets: (this.options.apiKey ? { apiKey: this.options.apiKey } : { password: PASSWORD }) as Record<
        string,
        string
      >,
      pinnedCertificate: null,
    };
  }

  get wrongConfig() {
    return { ...this.config, secrets: { password: 'not-the-password' } };
  }

  async start(): Promise<this> {
    if (this.server) return this;
    this.server = createServer((request, response) => void this.handle(request, response));
    await new Promise<void>((resolve) => this.server?.listen(this.port, '127.0.0.1', resolve));
    this.port = (this.server.address() as AddressInfo).port;
    return this;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  async setOffline(offline: boolean): Promise<void> {
    if (offline) await this.stop();
    else await this.start();
  }

  /** The next request with the old nonce is told that it is stale. */
  expireNonce(): void {
    this.nonce = randomBytes(12).toString('hex');
  }

  addFile(name: string, meta: Record<string, unknown> = {}, data: Buffer = Buffer.alloc(0)): void {
    const extension = name.slice(name.lastIndexOf('.') + 1, name.lastIndexOf('.') + 4).toUpperCase();
    this.stored.set(name, { short: `FILE~${this.stored.size + 1}.${extension}`, data, meta });
  }

  print(job: FakeJob): void {
    if (!this.stored.has(job.fileName)) {
      this.addFile(job.fileName, {
        ...(job.grams === undefined ? {} : { 'filament used [g]': job.grams }),
        ...(job.durationSeconds === undefined ? {} : { estimated_print_time: job.durationSeconds }),
      });
    }
    this.job = { id: this.nextJob++, name: job.fileName, progress: 0 };
    this.raw = 'PRINTING';
  }

  progress(percent: number): void {
    if (this.job) this.job.progress = percent;
  }

  finish(): void {
    this.progress(100);
    this.raw = 'FINISHED';
  }

  fail(): void {
    this.raw = 'ERROR';
    this.message = 'Heating failed';
  }

  state(): PrinterState {
    const states: Record<string, PrinterState> = {
      PRINTING: 'printing',
      PAUSED: 'paused',
      FINISHED: 'finished',
      STOPPED: 'cancelled',
      ERROR: 'error',
    };
    return states[this.raw] ?? 'idle';
  }

  files(): string[] {
    return [...this.stored.keys()];
  }

  content(name: string): Buffer | undefined {
    return this.stored.get(name)?.data;
  }

  light(): boolean | null {
    return null;
  }

  private authorized(request: IncomingMessage): { ok: boolean; stale: boolean } {
    if (this.options.apiKey) return { ok: request.headers['x-api-key'] === this.options.apiKey, stale: false };
    const header = request.headers.authorization ?? '';
    const value = (key: string) => new RegExp(`[ ,]${key}="?([^",]*)`).exec(header)?.[1];
    const nonce = value('nonce');
    if (!header.startsWith('Digest ') || !nonce) return { ok: false, stale: false };
    const ha1 = md5(`maker:${REALM}:${PASSWORD}`);
    const ha2 = md5(`${request.method}:${value('uri')}`);
    const expected =
      this.options.digest === 'legacy'
        ? md5(`${ha1}:${nonce}:${ha2}`)
        : md5(`${ha1}:${nonce}:${value('nc')}:${value('cnonce')}:auth:${ha2}`);
    const ok = value('username') === 'maker' && value('uri') === request.url && value('response') === expected;
    return { ok: ok && nonce === this.nonce, stale: ok && nonce !== this.nonce };
  }

  private challenge(stale: boolean): string {
    if (this.options.digest === 'legacy') return `Digest realm="${REALM}", nonce=${this.nonce}, stale="${stale}`;
    return `Digest realm="${REALM}", nonce="${this.nonce}", qop="auth", opaque="abc", stale=${stale}`;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const path = decodeURIComponent((request.url ?? '').split('?')[0]);
    const method = request.method ?? 'GET';
    const record = { method, path, headers: request.headers, status: 0 };
    this.requests.push(record);
    const answer = (status: number, body?: unknown, headers: Record<string, string> = {}) => {
      record.status = status;
      const data = Buffer.isBuffer(body) ? body : body === undefined ? undefined : JSON.stringify(body);
      response.writeHead(status, {
        'Content-Type': Buffer.isBuffer(body) ? 'image/png' : 'application/json',
        ...headers,
      });
      response.end(data);
    };
    if (this.redirectTo) return answer(302, undefined, { Location: this.redirectTo });
    const { ok, stale } = this.authorized(request);
    if (!ok) return answer(401, { title: 'Unauthorized', text: '' }, { 'WWW-Authenticate': this.challenge(stale) });
    this.route(method, path, request, Buffer.concat(chunks), answer);
  }

  private route(
    method: string,
    path: string,
    request: IncomingMessage,
    body: Buffer,
    answer: (status: number, body?: unknown) => void,
  ): void {
    if (path === '/api/v1/info') return answer(200, { serial: SERIAL, name: 'MuadDib', hostname: 'prusa-mk4' });
    if (path === '/api/v1/status') return answer(200, this.status());
    if (path === '/api/v1/storage')
      return answer(200, {
        storage_list: [
          { path: '/local', type: 'LOCAL', available: false, read_only: false },
          { path: '/usb', type: 'USB', available: true, read_only: false },
        ],
      });
    if (path === '/api/v1/cameras/snap') return this.options.camera ? answer(200, PNG) : answer(404);
    if (path === '/api/v1/job') {
      if (!this.job) return answer(204);
      const file = this.stored.get(this.job.name);
      return answer(200, {
        id: this.job.id,
        state: this.raw,
        progress: this.job.progress,
        time_printing: 60,
        file: {
          name: file?.short,
          display_name: this.job.name,
          path: '/usb',
          m_timestamp: 1648042843,
          meta: file?.meta,
        },
      });
    }
    const command = /^\/api\/v1\/job\/(\d+)(?:\/(pause|resume))?$/.exec(path);
    if (command) return answer(this.command(method, Number(command[1]), command[2]));
    if (path === '/api/v1/files/usb' && method === 'GET') return answer(200, this.folder());
    const file = /^\/api\/v1\/files\/usb\/(.+)$/.exec(path)?.[1];
    if (file) return this.file(method, file, request, body, answer);
    answer(404);
  }

  private status() {
    const busy = this.job && ['PRINTING', 'PAUSED', 'ATTENTION', 'BUSY'].includes(this.raw);
    return {
      printer: {
        state: this.raw,
        temp_nozzle: 214.9,
        target_nozzle: 215,
        temp_bed: 59.5,
        target_bed: 60,
        status_printer: this.message ? { ok: false, message: this.message } : { ok: true, message: 'OK' },
      },
      ...(busy && this.job
        ? { job: { id: this.job.id, progress: this.job.progress, time_remaining: 500, time_printing: 60 } }
        : {}),
    };
  }

  private command(method: string, id: number, action: string | undefined): number {
    if (this.job?.id !== id) return 404;
    if (method === 'DELETE' && !action) this.raw = 'STOPPED';
    else if (method === 'PUT' && action === 'pause' && this.raw === 'PRINTING') this.raw = 'PAUSED';
    else if (method === 'PUT' && action === 'resume' && this.raw === 'PAUSED') this.raw = 'PRINTING';
    else return 409;
    return 204;
  }

  private folder() {
    const children: unknown[] = [...this.stored].map(([name, file]) => ({
      name: file.short,
      display_name: name,
      type: 'PRINT_FILE',
      read_only: false,
      size: file.data.length,
      m_timestamp: 1648042843,
    }));
    return { name: 'usb', type: 'FOLDER', read_only: false, m_timestamp: 1648042843, children };
  }

  private file(
    method: string,
    requested: string,
    request: IncomingMessage,
    body: Buffer,
    answer: (status: number, body?: unknown) => void,
  ): void {
    const name = [...this.stored].find(([key, file]) => key === requested || file.short === requested)?.[0];
    if (method === 'PUT') {
      if (name && request.headers.overwrite !== '?1') return answer(409);
      this.addFile(requested, {}, body);
      return answer(201);
    }
    if (!name) return answer(404);
    const printing = this.job?.name === name && (this.raw === 'PRINTING' || this.raw === 'PAUSED');
    if (method === 'GET') return answer(200, { name, type: 'PRINT_FILE', meta: this.stored.get(name)?.meta });
    if (method === 'DELETE') {
      if (printing) return answer(409);
      this.stored.delete(name);
      return answer(204);
    }
    if (this.raw === 'PRINTING' || this.raw === 'PAUSED') return answer(409);
    this.print({ fileName: name });
    answer(204);
  }
}
