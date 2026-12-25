// HTTP against a printer: a time limit, no redirects (credentials never travel to another host), a size limit.
import { PrinterError } from '../contract';

export interface PrinterRequest extends Omit<RequestInit, 'redirect' | 'signal'> {
  timeoutMs: number;
}

/** `fetch` with a time limit that never follows a redirect. Throws `PrinterError` for network failures. */
export async function printerFetch(url: URL | string, { timeoutMs, ...init }: PrinterRequest): Promise<Response> {
  try {
    const response = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    if (response.status >= 300 && response.status < 400) throw new PrinterError('rejected', 'redirect refused');
    return response;
  } catch (error) {
    if (error instanceof PrinterError) throw error;
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    throw new PrinterError(timedOut ? 'timeout' : 'unreachable');
  }
}

/** Maps the status of a refused request to a `PrinterError`. */
export function refusal(status: number): PrinterError {
  if (status === 401 || status === 403) return new PrinterError('auth_failed');
  return new PrinterError('rejected', `status ${status}`);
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
