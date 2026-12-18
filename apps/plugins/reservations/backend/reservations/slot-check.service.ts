import type { PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { exceedsCapacity } from './capacity';
import { DirectoryService } from './directory.service';
import { ReservationError } from './errors';
import { OccupancyService } from './occupancy';
import { type BlockedSpan, blockedSpan } from './rules';

/**
 * The checks that need other bookings, shared by booking and changing. Maintenance is no check: it only warns
 * (`BookingOptionsService`), a booking may overlap it.
 */
@Injectable()
export class SlotCheckService {
  constructor(
    @Inject(OccupancyService) private readonly occupancy: OccupancyService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
  ) {}

  /**
   * Throws when the span finds no free slot for `userId`. Runs inside the serialized booking transaction (and under
   * the resource mutex), so concurrent bookings, changes and a concurrent limit change cannot exceed the limit.
   */
  async assertFree(
    scope: PluginTransactionScope,
    args: { resourceId: number; userId: number; span: BlockedSpan; now: Date; except?: number },
  ): Promise<void> {
    const { resourceId, userId, span, now, except } = args;
    const others = await this.occupancy.find({ resourceId, from: span.start, to: span.end, now, except, scope });
    const limit = await this.directory.getSessionLimit(resourceId, scope);
    if (limit <= 1) {
      if (others.length > 0) throw new ReservationError('OVERLAP', 'The time is already reserved');
      return;
    }
    if (others.some((other) => other.userId === userId)) {
      throw new ReservationError('OWN_OVERLAP', 'You already have a booking for this resource at that time');
    }
    if (exceedsCapacity(others.map(blockedSpan), span, limit)) {
      throw new ReservationError('OVERLAP', 'All slots are booked at that time');
    }
  }
}
