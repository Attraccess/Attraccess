import { ConflictException } from '@nestjs/common';

/**
 * A removal that could not clean up the device. The registration is only deleted once every step succeeded.
 * `partlyCleanedUp` marks steps after bootstrap SSH was restored, when earlier steps may already have changed the CC100.
 */
export function decommissionFailure(step: string, partlyCleanedUp = false): ConflictException {
  return new ConflictException(
    `Removal stopped while ${step}. The controller is still registered. Retry the removal, or use Force delete (the CC100 may then need a factory reset).${partlyCleanedUp ? ' The CC100 may already be partly cleaned up.' : ''}`,
  );
}

/** A claimed controller that Attraccess cannot reach over managed SSH. Retrying cannot help, only force delete. */
export function noManagedAccessFailure(): ConflictException {
  return new ConflictException(
    'This controller has no managed SSH access, so Attraccess cannot clean up the CC100. Use Force delete; the CC100 may then need a factory reset before it is commissioned again.',
  );
}
