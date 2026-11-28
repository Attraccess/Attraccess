import { ConflictException } from '@nestjs/common';

/** A removal that could not clean up the device. The registration is only deleted once every step succeeded. */
export function decommissionFailure(step: string): ConflictException {
  return new ConflictException(
    `Removal stopped while ${step}. The controller is still registered. Retry the removal, or use Force delete (the CC100 may then need a factory reset).`,
  );
}
