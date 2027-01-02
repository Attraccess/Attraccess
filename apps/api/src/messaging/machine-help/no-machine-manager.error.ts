import { NotFoundException } from '@nestjs/common';

/** Machine-readable code of `NoMachineManagerError` (field `code` of the 404 body). */
export const NO_MACHINE_MANAGER = 'NO_MACHINE_MANAGER';

/** Nobody else manages the machine, so there is nobody to ask for help. */
export class NoMachineManagerError extends NotFoundException {
  constructor() {
    super({
      statusCode: 404,
      error: 'Not Found',
      code: NO_MACHINE_MANAGER,
      message: 'Nobody else manages this machine',
    });
  }
}
