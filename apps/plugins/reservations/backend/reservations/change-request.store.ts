import type { PluginContext, PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { PLUGIN_CONTEXT } from '../constants';
import { tablesOf } from '../storage';
import type { ChangeRequestRow, ChangeRequestStatus, ChangeRequestWhere } from '../storage/change-request-table';

type ClosedStatus = Exclude<ChangeRequestStatus, 'open'>;

/**
 * Persistence for change requests. An open request counts only while `expiresAt` is ahead: the scheduler marks lapsed
 * ones within a minute, and until then every read here already ignores them.
 */
@Injectable()
export class ChangeRequestStore {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  private get requests() {
    return tablesOf(this.context).changeRequests;
  }

  private find(where: ChangeRequestWhere, scope?: PluginTransactionScope): Promise<ChangeRequestRow[]> {
    return this.requests.find({ where, orderBy: [{ field: 'startTime', direction: 'asc' }] }, { scope }) as Promise<
      ChangeRequestRow[]
    >;
  }

  async insert(row: Omit<ChangeRequestRow, 'id' | 'status'>, scope: PluginTransactionScope): Promise<ChangeRequestRow> {
    return (await this.requests.insert({ ...row, status: 'open' }, { scope })) as ChangeRequestRow;
  }

  async findOpen(reservationId: number, now: Date): Promise<ChangeRequestRow | null> {
    const [open] = await this.find({ reservationId, status: 'open', expiresAt: { gt: now } });
    return open ?? null;
  }

  async openByReservation(reservationIds: number[], now: Date): Promise<Map<number, ChangeRequestRow>> {
    if (reservationIds.length === 0) return new Map();
    const open = await this.find({ reservationId: { in: reservationIds }, status: 'open', expiresAt: { gt: now } });
    return new Map(open.map((request) => [request.reservationId, request]));
  }

  /** Open requests whose requested time (without buffers) overlaps [from, to); `to` null = no end. */
  findOpenOverlapping(
    resourceId: number,
    from: Date,
    to: Date | null,
    now: Date,
    scope?: PluginTransactionScope,
  ): Promise<ChangeRequestRow[]> {
    return this.find(
      {
        resourceId,
        status: 'open',
        expiresAt: { gt: now },
        endTime: { gt: from },
        ...(to ? { startTime: { lt: to } } : {}),
      },
      scope,
    );
  }

  /** Bookings with an open request, of these resources (`null` = all). */
  async reservationIdsWithOpen(resourceIds: number[] | null, now: Date): Promise<number[]> {
    const open = await this.find({
      status: 'open',
      expiresAt: { gt: now },
      ...(resourceIds ? { resourceId: { in: resourceIds } } : {}),
    });
    return open.map((request) => request.reservationId);
  }

  findLapsed(now: Date): Promise<ChangeRequestRow[]> {
    return this.find({ status: 'open', expiresAt: { lte: now } });
  }

  /** Closes matching open requests (compare-and-set on `open`) and returns how many this call closed. */
  close(
    where: { id: number } | { reservationId: number } | { resourceId: number },
    status: ClosedStatus,
    decision: Partial<Pick<ChangeRequestRow, 'decidedBy' | 'decisionReason' | 'decidedAt'>> = {},
    scope?: PluginTransactionScope,
  ): Promise<number> {
    return this.requests.update({ ...where, status: 'open' }, { ...decision, status }, { scope });
  }
}
