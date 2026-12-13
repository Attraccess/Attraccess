import type { CommandRefusalReason } from '../../shared/profiles';

/**
 * A command refused before anything was sent: nothing was dispatched, stored or audited. The REST API maps it to a
 * status; the device provider passes `reason` on.
 */
export class CommandRefusedError extends Error {
  constructor(
    readonly reason: CommandRefusalReason,
    message: string,
  ) {
    super(message);
    this.name = 'CommandRefusedError';
  }
}
