import { BadGatewayException, ConflictException, HttpException } from '@nestjs/common';

/**
 * Talking to the device failed (unreachable, unexpected reply, …). Surface the reason as a 502 instead of letting it
 * bubble up as an opaque 500. An HttpException raised on the way (a missing or rejected stored password) passes
 * through unchanged.
 */
export function toDeviceCommunicationException(err: unknown): HttpException {
  if (err instanceof HttpException) return err;
  return new BadGatewayException(err instanceof Error ? err.message : String(err));
}

/** Why the stored admin password cannot be used. */
export type AdminPasswordProblem = 'missing' | 'rejected' | 'undecryptable';

const MESSAGES: Record<AdminPasswordProblem, string> = {
  missing: 'No admin password is stored for this device. Store its admin password first.',
  rejected:
    'The device rejected the stored admin password. It was probably changed or the device was reset outside Attraccess. Store the current admin password again.',
  undecryptable:
    'The stored admin password can no longer be decrypted, for example because the server secret changed. Store the admin password again.',
};

/** The device needs its admin password, and Attraccess has no usable one stored (409). */
export class AdminPasswordUnavailableException extends ConflictException {
  constructor(readonly problem: AdminPasswordProblem) {
    super(MESSAGES[problem]);
  }
}
