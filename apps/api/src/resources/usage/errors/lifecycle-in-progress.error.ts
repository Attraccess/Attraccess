import { ConflictException } from '@nestjs/common';

/** A start, stop, takeover or project change of the resource is in progress and holds this one off. */
export class LifecycleInProgressError extends ConflictException {
  constructor() {
    super('A usage lifecycle operation is already in progress for this resource');
  }
}
