import { BadRequestException } from '@nestjs/common';

/** A maintenance was to start only if none is active, and one is. */
export class MaintenanceAlreadyActiveError extends BadRequestException {
  constructor() {
    super('The resource is already in maintenance');
  }
}
