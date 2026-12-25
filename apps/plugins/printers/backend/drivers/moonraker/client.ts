// Moonraker's HTTP API. Answers are wrapped in `result`; the API key, when there is one, only goes to the printer.
import { PrinterError, type DriverConfig } from '../contract';
import { baseUrl, printerFetch, readJson, refusal } from '../shared/http';
import { asObject } from '../shared/values';

export const DEFAULT_PORT = 7125;

export const printerPort = (config: DriverConfig): number => config.port ?? DEFAULT_PORT;

/** A path with every segment escaped; refuses anything that could leave its root. */
export function encodePath(path: string): string {
  const segments = path.split('/');
  if (!path || segments.some((segment) => segment === '' || segment === '.' || segment === '..'))
    throw new PrinterError('invalid', 'the path is not valid');
  return segments.map(encodeURIComponent).join('/');
}

export class MoonrakerClient {
  readonly base: string;

  constructor(
    private readonly config: DriverConfig,
    private readonly timeoutMs: number,
  ) {
    this.base = baseUrl(config.host, printerPort(config));
  }

  private headers(): Record<string, string> {
    const key = this.config.secrets.apiKey;
    return key ? { 'X-Api-Key': key } : {};
  }

  private async send(method: string, path: string, body?: FormData, timeoutMs = this.timeoutMs): Promise<unknown> {
    const response = await printerFetch(`${this.base}${path}`, {
      method,
      headers: this.headers(),
      body,
      timeoutMs,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw refusal(response.status);
    }
    try {
      return await readJson<unknown>(response);
    } catch (error) {
      if (error instanceof PrinterError) throw error;
      throw new PrinterError(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'unreachable');
    }
  }

  private unwrap(answer: unknown): unknown {
    const result = asObject(answer)?.result;
    if (result === undefined) throw new PrinterError('rejected', 'unexpected answer');
    return result;
  }

  async get<T>(path: string): Promise<T> {
    return this.unwrap(await this.send('GET', path)) as T;
  }

  async post(path: string): Promise<void> {
    await this.send('POST', path);
  }

  async delete(path: string): Promise<void> {
    await this.send('DELETE', path);
  }

  /** The upload answer is the only one Moonraker does not wrap in `result`. */
  async upload(form: FormData, timeoutMs: number): Promise<unknown> {
    const answer = await this.send('POST', '/server/files/upload', form, timeoutMs);
    return asObject(answer)?.result ?? answer;
  }
}
