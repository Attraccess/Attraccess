import {
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  ServiceUnavailableException,
  type HttpException,
} from '@nestjs/common';
import { SidecarClientError } from '../client/errors';

/** A message in the two languages of the UI, which the core device page shows instead of `message`. */
export type ErrorText = { en: string; de: string };

/**
 * Error bodies of these features are `{ code, message }`: the code is a stable string the UI maps to its own text.
 * `text` is added where the core device page shows the error too.
 */
export const conflict = (code: string, message: string, text?: ErrorText) =>
  new ConflictException({ code, message, ...(text && { text }) });
export const forbidden = (code: string, message: string) => new ForbiddenException({ code, message });

export const NOT_CONNECTED = 'The Matter sidecar is not connected.';
export const STORAGE_UNAVAILABLE = 'The Matter sidecar has no storage attached: Matter is paused.';

/** The contract code of a sidecar failure, or `internal` for anything else. Never the message: it is not ours. */
export function sidecarCode(error: unknown): string {
  return error instanceof SidecarClientError ? String(error.code) : 'internal';
}

const unavailable = (code: string, message: string, text: ErrorText) =>
  new ServiceUnavailableException({ code, message, text });

/** What an administrator hears about a failed sidecar call. Only our own wording. */
export function sidecarFailure(error: unknown): HttpException {
  switch (sidecarCode(error)) {
    case 'fabric_exists':
      return conflict('fabric_exists', 'The sidecar already has a fabric.', {
        en: 'The sidecar already has a fabric.',
        de: 'Der Sidecar hat bereits eine Fabric.',
      });
    case 'fabric_absent':
      return conflict('fabric_absent', 'There is no Matter fabric yet.', {
        en: 'There is no Matter fabric yet.',
        de: 'Es gibt noch keine Matter-Fabric.',
      });
    case 'busy':
      return conflict('busy', 'The Matter sidecar is busy with another operation. Try again shortly.', {
        en: 'The Matter sidecar is busy with another operation. Try again shortly.',
        de: 'Der Matter-Sidecar ist mit einem anderen Vorgang beschäftigt. Versuchen Sie es gleich noch einmal.',
      });
    case 'storage_unavailable':
      return unavailable('storage_unavailable', STORAGE_UNAVAILABLE, {
        en: STORAGE_UNAVAILABLE,
        de: 'Matter pausiert: Der Sidecar hat keinen Speicher angebunden.',
      });
    case 'sidecar_unavailable':
    case 'timeout':
    case 'network':
      return unavailable('sidecar_unavailable', 'The Matter sidecar could not be reached.', {
        en: 'The Matter sidecar could not be reached.',
        de: 'Der Matter-Sidecar war nicht erreichbar.',
      });
    default:
      return new InternalServerErrorException({
        code: 'sidecar_error',
        message: 'The Matter sidecar refused the request.',
        text: {
          en: 'The Matter sidecar refused the request.',
          de: 'Der Matter-Sidecar hat die Anfrage abgelehnt.',
        },
      });
  }
}
