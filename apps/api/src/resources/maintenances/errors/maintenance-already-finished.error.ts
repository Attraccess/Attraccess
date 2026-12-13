import { BadRequestException } from '@nestjs/common';

/** Somebody finished the maintenance before. */
export class MaintenanceAlreadyFinishedError extends BadRequestException {
  constructor() {
    super('Maintenance is already finished');
  }
}
