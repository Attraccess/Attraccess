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
import type { LicenseServerCredentials } from './license-server-state.service';

export const LICENSE_SERVER_REQUEST_TIMEOUT_MS = 15_000;

/** The license server answered, but not with success. `status` 401: the server does not know this instance. */
export class LicenseServerHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'LicenseServerHttpError';
  }
}

/**
 * What an operator can read in the settings when a request failed before an answer came: Node's own "fetch failed"
 * hides the reason in `cause`.
 */
function unreachable(error: unknown): Error {
  if ((error as Error)?.name === 'TimeoutError') {
    return new Error(`The license server did not answer within ${LICENSE_SERVER_REQUEST_TIMEOUT_MS / 1000} seconds`);
  }
  const code = (error as { cause?: { code?: unknown } })?.cause?.code;
  return new Error(
    typeof code === 'string' ? `Could not reach the license server (${code})` : 'Could not reach the license server',
  );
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
    if (!response.ok || !response.body) throw new LicenseServerHttpError(response.status, `HTTP ${response.status}`);
    handlers.onOpen();
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      let boundary: number;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, '');
        // Comment lines (`:`) are heartbeats; only the event name matters, the event carries no data.
        const event = block.split(/\r?\n/).find((line) => line.startsWith('event:'));
        if (event?.slice(6).trim() === LICENSE_SERVER_EVENTS.keysChanged) handlers.onKeysChanged();
      }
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
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...this.authHeaders(credentials) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(LICENSE_SERVER_REQUEST_TIMEOUT_MS),
    }).catch((error: unknown) => {
      throw unreachable(error);
    });
    if (!response.ok) throw new LicenseServerHttpError(response.status, `HTTP ${response.status}`);
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw new Error('The license server sent an answer this version does not understand');
    return parsed.data;
  }
}
