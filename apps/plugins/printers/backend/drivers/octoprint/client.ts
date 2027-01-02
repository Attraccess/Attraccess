// OctoPrint's REST API. The API key goes to the printer's own address and nowhere else.
import { PrinterError, type DriverConfig } from '../contract';
import { baseUrl, printerFetch, readJson, refusal } from '../shared/http';

export class OctoPrintClient {
  readonly base: string;

  constructor(
    private readonly config: DriverConfig,
    private readonly timeoutMs: number,
  ) {
    this.base = baseUrl(config.host, config.port);
  }

  private headers(json: boolean): Record<string, string> {
    const key = this.config.secrets.apiKey;
    return {
      ...(key ? { 'X-Api-Key': key } : {}),
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    };
  }

  /** The response, whatever its status; the caller reads or cancels the body. */
  raw(method: string, path: string, body?: FormData | object, timeoutMs = this.timeoutMs): Promise<Response> {
    const json = body !== undefined && !(body instanceof FormData);
    return printerFetch(`${this.base}${path}`, {
      method,
      headers: this.headers(json),
      body: json ? JSON.stringify(body) : (body as FormData | undefined),
      timeoutMs,
    });
  }

  private async send(method: string, path: string, body?: FormData | object, timeoutMs?: number): Promise<Response> {
    const response = await this.raw(method, path, body, timeoutMs);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw refusal(response.status);
    }
    return response;
  }

  private async json<T>(response: Response): Promise<T> {
    try {
      return await readJson<T>(response);
    } catch (error) {
      // The answer began: the printer has taken the request.
      throw error instanceof PrinterError ? error : new PrinterError('timeout');
    }
  }

  async get<T>(path: string): Promise<T> {
    return this.json<T>(await this.send('GET', path));
  }

  async post<T>(path: string, body: FormData | object, timeoutMs?: number): Promise<T> {
    return this.json<T>(await this.send('POST', path, body, timeoutMs));
  }

  /** For requests whose answer does not matter, such as the ones OctoPrint answers with 204. */
  async act(method: 'POST' | 'DELETE', path: string, body?: object): Promise<void> {
    const response = await this.send(method, path, body);
    await response.body?.cancel().catch(() => undefined);
  }
}
