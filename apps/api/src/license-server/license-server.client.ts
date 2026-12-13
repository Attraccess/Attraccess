import { Injectable } from '@nestjs/common';
import {
  LICENSE_SERVER_EVENTS,
  LICENSE_SERVER_PATHS,
  registerResponseSchema,
  syncResponseSchema,
  telemetryResponseSchema,
  type RegisterRequest,
  type RegisterResponse,
  type SyncRequest,
  type SyncResponse,
  type TelemetryReport,
  type TelemetryResponse,
} from '@attraccess/license-server-protocol';
import type { z } from 'zod';
import { LicenseServerError, LicenseServerHttpError } from './license-server-errors';
import type { LicenseServerCredentials } from './license-server-state.service';

export { LicenseServerHttpError } from './license-server-errors';

export const LICENSE_SERVER_REQUEST_TIMEOUT_MS = 15_000;
/** The largest JSON answer read; a key list of 20 keys stays far below it. */
export const LICENSE_SERVER_MAX_ANSWER_BYTES = 1024 * 1024;
/** The longest event stream line kept while waiting for its end; events carry no data, so real lines are short. */
export const LICENSE_SERVER_MAX_EVENT_LINE_CHARS = 64 * 1024;

/**
 * What an operator can read in the settings when a request failed before an answer came: Node's own "fetch failed"
 * hides the reason in `cause`.
 */
function unreachable(error: unknown): LicenseServerError {
  if ((error as Error)?.name === 'TimeoutError') {
    return new LicenseServerError(
      'timeout',
      `The license server did not answer within ${LICENSE_SERVER_REQUEST_TIMEOUT_MS / 1000} seconds`,
    );
  }
  const code = (error as { cause?: { code?: unknown } })?.cause?.code;
  return new LicenseServerError(
    'unreachable',
    typeof code === 'string' ? `Could not reach the license server (${code})` : 'Could not reach the license server',
  );
}

function badAnswer(detail: string): LicenseServerError {
  return new LicenseServerError('bad-answer', `The license server sent ${detail}`);
}

/** The body as text, refusing more than `maxBytes` without reading the rest. */
async function readText(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw badAnswer('an answer that is too large');
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw badAnswer('an answer that is too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Reads server-sent events line by line: only the `event:` name of each event matters (events carry no data, comment
 * lines are heartbeats). Each character is looked at once, and an unfinished line longer than
 * {@link LICENSE_SERVER_MAX_EVENT_LINE_CHARS} fails the stream instead of growing without end.
 */
export class EventStreamParser {
  private line = '';
  private event: string | null = null;

  constructor(private readonly onEvent: (name: string) => void) {}

  push(text: string): void {
    let start = 0;
    for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', start)) {
      this.endLine(this.line + text.slice(start, index));
      this.line = '';
      start = index + 1;
    }
    this.line += text.slice(start);
    if (this.line.length > LICENSE_SERVER_MAX_EVENT_LINE_CHARS) {
      throw badAnswer('an event stream line longer than 64 KiB');
    }
  }

  private endLine(raw: string): void {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line === '') {
      if (this.event !== null) this.onEvent(this.event);
      this.event = null;
    } else if (line.startsWith('event:')) {
      this.event = line.slice(6).trim();
    }
  }
}

/** The HTTP side of the protocol. Knows no state: callers pass the server URL and credentials. */
@Injectable()
export class LicenseServerClient {
  register(baseUrl: string, body: RegisterRequest): Promise<RegisterResponse> {
    return this.post(baseUrl, LICENSE_SERVER_PATHS.register, body, registerResponseSchema);
  }

  sync(baseUrl: string, credentials: LicenseServerCredentials, body: SyncRequest): Promise<SyncResponse> {
    return this.post(baseUrl, LICENSE_SERVER_PATHS.sync, body, syncResponseSchema, credentials);
  }

  telemetry(baseUrl: string, credentials: LicenseServerCredentials, body: TelemetryReport): Promise<TelemetryResponse> {
    return this.post(baseUrl, LICENSE_SERVER_PATHS.telemetry, body, telemetryResponseSchema, credentials);
  }

  /**
   * Holds the event stream open until it ends, fails or `signal` aborts. `onOpen` runs once the server accepted the
   * stream; `onKeysChanged` for each `keys-changed` event. Resolves when the stream closes normally.
   */
  async listen(
    baseUrl: string,
    credentials: LicenseServerCredentials,
    handlers: { onOpen: () => void; onKeysChanged: () => void },
    signal: AbortSignal,
  ): Promise<void> {
    const response = await fetch(`${baseUrl}${LICENSE_SERVER_PATHS.events}`, {
      headers: { ...this.authHeaders(credentials), accept: 'text/event-stream' },
      signal,
    }).catch((error: unknown) => {
      throw signal.aborted ? error : unreachable(error);
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new LicenseServerHttpError(response.status, `HTTP ${response.status}`);
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.body || !/^text\/event-stream\b/i.test(contentType.trim())) {
      // A proxy's error page or a captive portal, not the license server.
      await response.body?.cancel().catch(() => undefined);
      throw badAnswer('something other than an event stream');
    }
    handlers.onOpen();
    const parser = new EventStreamParser((name) => {
      if (name === LICENSE_SERVER_EVENTS.keysChanged) handlers.onKeysChanged();
    });
    const decoder = new TextDecoder();
    // Leaving the loop by a throw cancels the body, which closes the connection.
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      parser.push(decoder.decode(chunk, { stream: true }));
    }
  }

  private authHeaders(credentials?: LicenseServerCredentials): Record<string, string> {
    return credentials ? { authorization: `Bearer ${credentials.instanceSecret}` } : {};
  }

  private async post<S extends z.ZodType>(
    baseUrl: string,
    path: string,
    body: unknown,
    schema: S,
    credentials?: LicenseServerCredentials,
  ): Promise<z.infer<S>> {
    const timeout = AbortSignal.timeout(LICENSE_SERVER_REQUEST_TIMEOUT_MS);
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...this.authHeaders(credentials) },
      body: JSON.stringify(body),
      signal: timeout,
    }).catch((error: unknown) => {
      throw unreachable(error);
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new LicenseServerHttpError(response.status, `HTTP ${response.status}`);
    }
    let text: string;
    try {
      text = await readText(response, LICENSE_SERVER_MAX_ANSWER_BYTES);
    } catch (error) {
      if (error instanceof LicenseServerError) throw error;
      // The timeout covers the body too.
      throw unreachable(error);
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw badAnswer('an answer this version does not understand');
    return parsed.data;
  }
}
