// HTTP against a printer: a time limit, no redirects (credentials never travel to another host), a size limit.
import { request } from 'node:http';
import { PrinterError, type CommandResult } from '../contract';

export interface PrinterRequest extends Omit<RequestInit, 'redirect' | 'signal'> {
  timeoutMs: number;
}

/** Failures from before the request left: the printer has certainly not acted on it. */
const NOT_SENT = new Set([
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function wasNotSent(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown; errors?: unknown[] } } | null)?.cause;
  // A host name with several addresses fails with one error per address.
  const codes = [cause?.code, ...(cause?.errors ?? []).map((item) => (item as { code?: unknown } | null)?.code)];
  return codes.some((code) => typeof code === 'string' && NOT_SENT.has(code));
}

/**
 * `fetch` with a time limit that never follows a redirect. Throws `PrinterError` for network failures: `unreachable`
 * when the request never left, `timeout` when no answer came and the printer may have acted on it all the same.
 */
export async function printerFetch(url: URL | string, { timeoutMs, ...init }: PrinterRequest): Promise<Response> {
  try {
    const response = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    if (response.status >= 300 && response.status < 400) throw new PrinterError('rejected', 'redirect refused');
    return response;
  } catch (error) {
    if (error instanceof PrinterError) throw error;
    throw new PrinterError(wasNotSent(error) ? 'unreachable' : 'timeout');
  }
}

/**
 * A POST that may be answered later than the five minutes `fetch` waits at most. Gives the status; follows no redirect.
 * Throws like `printerFetch`.
 */
export function postSlowly(url: string, headers: Record<string, string>, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    let isConnected = false;
    const sent = request(
      url,
      {
        method: 'POST',
        agent: false,
        signal: AbortSignal.timeout(timeoutMs),
        headers: { ...headers, 'Content-Length': 0 },
      },
      (response) => {
        response.on('error', () => undefined).resume();
        resolve(response.statusCode ?? 0);
      },
    );
    sent.on('socket', (socket) => socket.once('connect', () => (isConnected = true)));
    sent.on('error', () => reject(new PrinterError(isConnected ? 'timeout' : 'unreachable')));
    sent.end();
  });
}

/** Maps the status of a refused request to a `PrinterError`. */
export function refusal(status: number): PrinterError {
  if (status === 401 || status === 403) return new PrinterError('auth_failed');
  return new PrinterError('rejected', `status_${status}`);
}

/** The body, refused when it is larger than `maxBytes`. */
export async function readLimited(response: Response, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > maxBytes) throw new PrinterError('rejected', 'answer too large');
      chunks.push(Buffer.from(chunk));
    }
  }
  return Buffer.concat(chunks);
}

const MAX_JSON_BYTES = 4 * 1024 * 1024;

export async function readJson<T>(response: Response): Promise<T> {
  const body = await readLimited(response, MAX_JSON_BYTES);
  try {
    return JSON.parse(body.toString('utf8')) as T;
  } catch {
    throw new PrinterError('rejected', 'answer is not JSON');
  }
}

/** `http://host:port`; IPv6 addresses are bracketed. Never takes anything from a printer-supplied URL. */
export function baseUrl(host: string, port: number | null, scheme: 'http' | 'https' | 'ws' | 'wss' = 'http'): string {
  const name = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `${scheme}://${name}${port ? `:${port}` : ''}`;
}

/** A path with every segment escaped; refuses anything that could leave its folder. */
export function encodePath(path: string): string {
  const segments = path.split('/');
  if (!path || segments.some((segment) => segment === '' || segment === '.' || segment === '..'))
    throw new PrinterError('invalid', 'the path is not valid');
  return segments.map(encodeURIComponent).join('/');
}

/** How a command went whose request failed. */
export function commandFailure(error: unknown): CommandResult {
  const { code, message } = error instanceof PrinterError ? error : new PrinterError('timeout');
  if (code === 'invalid' || code === 'not_supported') return { outcome: 'refused', reason: code };
  if (code === 'timeout') return { outcome: 'unconfirmed', reason: code };
  if (code === 'unreachable') return { outcome: 'unreachable', reason: code };
  return { outcome: 'rejected', reason: message.startsWith('status_') ? message : code };
}
