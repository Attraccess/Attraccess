// Sends one HTTP request of a self-defined device and says what came of it. Errors of the HTTP library hold the whole
// request, logins included, so they end here: only a reason leaves.
import type { CustomDeviceReason } from '@attraccess/application-models';
import axios from 'axios';
import type { HttpCall } from './http-call';

export const ACTION_ANSWER_BYTES = 10 * 1024 * 1024;
export const STATE_ANSWER_BYTES = 1024 * 1024;

export type HttpOutcome =
  | { kind: 'answer'; status: number; data: unknown }
  /** Nothing was sent. */
  | { kind: 'unreachable' | 'refused'; reason: CustomDeviceReason }
  /** It may have been sent and done. */
  | { kind: 'unknown'; reason: CustomDeviceReason };

const CONNECT_REASONS: Readonly<Record<string, CustomDeviceReason>> = {
  ECONNREFUSED: 'connection_refused',
  ENOTFOUND: 'host_not_found',
  EAI_AGAIN: 'host_not_found',
  EHOSTUNREACH: 'network_unreachable',
  ENETUNREACH: 'network_unreachable',
  EHOSTDOWN: 'network_unreachable',
  EADDRNOTAVAIL: 'network_unreachable',
};

const REFUSED_CODES = new Set(['ERR_INVALID_URL', 'ERR_UNSUPPORTED_PROTOCOL', 'ERR_BAD_OPTION_VALUE']);
const INVALID_CODES = new Set(['ERR_INVALID_CHAR', 'ERR_INVALID_HTTP_TOKEN', 'ERR_BAD_REQUEST', 'ERR_BAD_OPTION']);
const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|ERR_TLS|EPROTO|ERR_SSL/;
const LOST_CODES = new Set(['ECONNRESET', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE']);

function outcomeOfError(error: unknown): Exclude<HttpOutcome, { kind: 'answer' }> {
  const { code = '', message = '' } = (error ?? {}) as { code?: string; message?: string };
  const connecting = CONNECT_REASONS[code];
  if (connecting) return { kind: 'unreachable', reason: connecting };
  // The operating system gave up connecting; a timeout of ours has another text.
  if (code === 'ETIMEDOUT' && message.startsWith('connect ')) return { kind: 'unreachable', reason: 'timeout' };
  if (['ETIMEDOUT', 'ECONNABORTED', 'ERR_CANCELED'].includes(code)) return { kind: 'unknown', reason: 'timeout' };
  if (CERTIFICATE.test(code)) return { kind: 'unreachable', reason: 'certificate_invalid' };
  if (REFUSED_CODES.has(code)) return { kind: 'refused', reason: 'address_invalid' };
  if (INVALID_CODES.has(code)) return { kind: 'refused', reason: 'request_invalid' };
  if (code === 'ERR_FR_TOO_MANY_REDIRECTS') return { kind: 'unknown', reason: 'too_many_redirects' };
  if (message.startsWith('maxContentLength')) return { kind: 'unknown', reason: 'answer_too_large' };
  return { kind: 'unknown', reason: LOST_CODES.has(code) ? 'connection_lost' : 'failed' };
}

export interface ExchangeOptions {
  maxBytes: number;
  /** The answer as it came; otherwise JSON is parsed when it is JSON. */
  text?: boolean;
  /** For the whole answer; null: no limit. */
  timeoutMs: number | null;
}

/** Never throws. */
export async function exchange(
  { url, method, headers, sensitive, body }: HttpCall,
  { maxBytes, text = false, timeoutMs }: ExchangeOptions,
): Promise<HttpOutcome> {
  try {
    const { status, data } = await axios.request({
      url,
      method,
      headers,
      data: body,
      sensitiveHeaders: sensitive,
      maxContentLength: maxBytes,
      validateStatus: () => true,
      ...(text ? { responseType: 'text' as const } : {}),
      // The signal also ends an answer that trickles in.
      ...(timeoutMs === null ? {} : { timeout: timeoutMs, signal: AbortSignal.timeout(timeoutMs) }),
    });
    return { kind: 'answer', status, data };
  } catch (error) {
    return outcomeOfError(error);
  }
}

export const isSuccess = (status: number): boolean => status >= 200 && status < 300;

export type TextAnswer = { text: string } | { reason: string; text: string | null; status: number | null };

/** The text a state is taken from, or why there is none. */
export async function fetchText(call: HttpCall, timeoutMs: number): Promise<TextAnswer> {
  const outcome = await exchange(call, { maxBytes: STATE_ANSWER_BYTES, text: true, timeoutMs });
  if (outcome.kind !== 'answer') return { reason: outcome.reason, text: null, status: null };
  const text = typeof outcome.data === 'string' ? outcome.data : '';
  if (isSuccess(outcome.status)) return { text };
  return { reason: `HTTP ${outcome.status}`, text, status: outcome.status };
}
