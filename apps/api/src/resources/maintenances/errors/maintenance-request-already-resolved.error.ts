import { BadRequestException } from '@nestjs/common';

/** Somebody converted or dismissed the maintenance request before. */
export class MaintenanceRequestAlreadyResolvedError extends BadRequestException {
  constructor() {
    super('Maintenance request is already resolved');
  }
}
