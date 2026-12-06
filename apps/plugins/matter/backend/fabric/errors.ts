import {
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  ServiceUnavailableException,
  type HttpException,
} from '@nestjs/common';
import { SidecarClientError } from '../client/errors';

/** Error bodies of these features are `{ code, message }`: the code is a stable string the UI maps to its own text. */
export const conflict = (code: string, message: string) => new ConflictException({ code, message });
export const forbidden = (code: string, message: string) => new ForbiddenException({ code, message });

export const NOT_CONNECTED = 'The Matter sidecar is not connected.';
export const STORAGE_UNAVAILABLE = 'The Matter sidecar has no storage attached: Matter is paused.';

/** The contract code of a sidecar failure, or `internal` for anything else. Never the message: it is not ours. */
export function sidecarCode(error: unknown): string {
  return error instanceof SidecarClientError ? String(error.code) : 'internal';
}

const unavailable = (code: string, message: string) => new ServiceUnavailableException({ code, message });

/** What an administrator hears about a failed sidecar call. Only our own wording. */
export function sidecarFailure(error: unknown): HttpException {
  switch (sidecarCode(error)) {
    case 'fabric_exists':
      return conflict('fabric_exists', 'The sidecar already has a fabric.');
    case 'fabric_absent':
      return conflict('fabric_absent', 'There is no Matter fabric yet.');
    case 'busy':
      return conflict('busy', 'The Matter sidecar is busy with another operation. Try again shortly.');
    case 'storage_unavailable':
      return unavailable('storage_unavailable', STORAGE_UNAVAILABLE);
    case 'sidecar_unavailable':
    case 'timeout':
    case 'network':
      return unavailable('sidecar_unavailable', 'The Matter sidecar could not be reached.');
    default:
      return new InternalServerErrorException({
        code: 'sidecar_error',
        message: 'The Matter sidecar refused the request.',
      });
  }
}
