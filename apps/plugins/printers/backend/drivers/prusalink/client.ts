// Requests to one PrusaLink: API key and digest authentication on top of `printerFetch`.
import type { DriverConfig } from '../contract';
import { baseUrl, printerFetch, readJson, refusal } from '../shared/http';
import { digestAuthorization, parseChallenge, type DigestChallenge } from './digest';

export interface PrusaRequest {
  headers?: Record<string, string>;
  /** Called for every attempt, so that a stream can be sent again after a new nonce. */
  body?: () => RequestInit['body'];
  timeoutMs?: number;
}

export const DEFAULT_USERNAME = 'maker';

export const discard = async (response: Response): Promise<void> => {
  await response.body?.cancel().catch(() => undefined);
};

export class PrusaClient {
  private challenge: DigestChallenge | null = null;
  private count = 0;

  constructor(
    private readonly config: DriverConfig,
    private readonly timeoutMs: number,
  ) {}

  /** One request. A 401 with a digest challenge means nothing was done, so it is sent once more with that nonce. */
  async request(method: string, path: string, options: PrusaRequest = {}): Promise<Response> {
    const url = new URL(baseUrl(this.config.host, this.config.port) + path);
    const response = await this.send(method, url, options);
    if (response.status !== 401 || !this.config.secrets.password) return response;
    const challenge = parseChallenge(response.headers.get('www-authenticate'));
    if (!challenge) return response;
    this.challenge = challenge;
    this.count = 0;
    await discard(response);
    return this.send(method, url, options);
  }

  /** The JSON answer of a GET; null for 204. Throws `PrinterError`. */
  async get<T>(path: string): Promise<T | null> {
    const response = await this.request('GET', path);
    if (response.status === 204) return null;
    if (!response.ok) {
      await discard(response);
      throw refusal(response.status);
    }
    return readJson<T>(response);
  }

  private send(method: string, url: URL, { headers, body, timeoutMs }: PrusaRequest): Promise<Response> {
    const all: Record<string, string> = { Accept: 'application/json', ...headers };
    const { apiKey, password } = this.config.secrets;
    if (apiKey) all['X-Api-Key'] = apiKey;
    if (password && this.challenge) {
      this.count += 1;
      all.Authorization = digestAuthorization(this.challenge, {
        username: this.config.options.username || DEFAULT_USERNAME,
        password,
        method,
        uri: url.pathname + url.search,
        count: this.count,
      });
    }
    const payload = body?.();
    return printerFetch(url, {
      method,
      headers: all,
      timeoutMs: timeoutMs ?? this.timeoutMs,
      ...(payload ? { body: payload, duplex: 'half' } : {}),
    });
  }
}
