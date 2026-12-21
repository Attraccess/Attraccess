import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { AvailabilityDto, CalendarDto, ManagedReservationListDto, ReservationDto } from '../api/dto.response';
import { Clock, PLUGIN_CONTEXT, RESERVATION_CLOCK } from '../constants';
import { ReservationRow, ReservationStatus } from '../storage/reservation-table';
import { VisibilityService } from '../ical/visibility.service';
import { GlobalSettingsService } from '../settings/global-settings.service';
import { ResourceSettingsService } from '../settings/resource-settings.service';
import type { ResourceSettings } from '../settings/settings.model';
import { AccessService, type CanBookResult } from './access.service';
import type { ReservationActor } from './actor';
import { ChangeRequestStore } from './change-request.store';
import { DirectoryService } from './directory.service';
import { ReservationError } from './errors';
import { Viewer, presentReservation } from './presenter';
import { OccupancyService } from './occupancy';
import { ReservationStore } from './reservation.store';
import { ReservationService } from './reservation.service';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
export const MAX_AVAILABILITY_RANGE_DAYS = 62;
export const MANAGE_PAGE_SIZE = 25;
/** Bookings one calendar answer holds at most (per source: the caller's own and the managed resources'). */
export const CALENDAR_LIMIT = 1000;
/** Decisions the manager list of open requests holds at most, earliest start first. */
export const AWAITING_DECISION_LIMIT = 500;

/** Which rows' resources the caller manages, from an already loaded list of managed ids (`null`: all). */
function managedMap(rows: readonly ReservationRow[], managedIds: number[] | null): Map<number, boolean> {
  const managed = managedIds === null ? null : new Set(managedIds);
  return new Map(rows.map((row) => [row.resourceId, managed === null || managed.has(row.resourceId)] as const));
}

/** Read side: availability, my bookings, manager list. Everything leaving here is already redacted. */
@Injectable()
export class ReservationQueryService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(ReservationStore) private readonly store: ReservationStore,
    @Inject(ResourceSettingsService) private readonly settings: ResourceSettingsService,
    @Inject(GlobalSettingsService) private readonly globalSettings: GlobalSettingsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(RESERVATION_CLOCK) private readonly clock: Clock,
    @Inject(VisibilityService) private readonly visibility: VisibilityService,
    @Inject(ChangeRequestStore) private readonly changeRequests: ChangeRequestStore,
    @Inject(OccupancyService) private readonly occupancy: OccupancyService,
  ) {}

  /**
   * Maps entities to DTOs with names and manager flags resolved in bulk: one managed-resources lookup and one
   * visibility filter (only when `knownManaged` does not cover every resource), another one for the caller's own
   * bookings elsewhere, and 2 name queries.
   */
  async present(
    actor: ReservationActor,
    rows: ReservationRow[],
    knownManaged?: Map<number, boolean>,
  ): Promise<ReservationDto[]> {
    const known = knownManaged ?? new Map<number, boolean>();
    // Managing a machine that is hidden from the actor does not count, as for `get` and the decisions.
    const managed = rows.every((row) => known.has(row.resourceId))
      ? []
      : await this.visibleManagedIds(actor, await this.access.managedResourceIds(actor));
    const managedIds = new Set(managed ?? []);
    const isManager = (resourceId: number) => known.get(resourceId) ?? (managed === null || managedIds.has(resourceId));
    // Only the resources of other people's bookings need core's attribution answer.
    const attributed = await this.access.attributionResourceIds(
      actor,
      rows.filter((row) => row.userId !== actor.userId && !isManager(row.resourceId)).map((row) => row.resourceId),
    );
    const ownUnmanaged = rows.filter((row) => row.userId === actor.userId && !isManager(row.resourceId));
    const seen = new Set(
      await this.visibility.filterVisible(actor, [...new Set(ownUnmanaged.map((row) => row.resourceId))]),
    );
    const viewer: Viewer = {
      userId: actor.userId,
      isManager,
      seesResource: (resourceId) => seen.has(resourceId),
      seesHolderName: (resourceId) => attributed.has(resourceId),
    };
    const visibleUserIds = rows
      .filter((row) => row.userId === actor.userId || isManager(row.resourceId) || attributed.has(row.resourceId))
      .map((row) => row.userId);
    const [resourceNames, userNames] = await Promise.all([
      this.directory.getResourceNames(rows.map((row) => row.resourceId)),
      this.directory.getUserNames(visibleUserIds),
    ]);
    const now = this.clock();
    const changes = await this.changeRequests.openByReservation(
      rows.filter((row) => row.status === 'confirmed').map((row) => row.id),
      now,
    );
    return rows.map((row) =>
      presentReservation(row, viewer, {
        now,
        resourceName: resourceNames.get(row.resourceId) ?? null,
        userName: userNames.get(row.userId) ?? null,
        change: changes.get(row.id) ?? null,
        enabled: this.settings.getCachedSettings(row.resourceId).enabled,
      }),
    );
  }

  async get(actor: ReservationActor, id: number): Promise<ReservationDto> {
    const { reservation, isManager } = await this.reservations.getForActor(actor, id);
    return (await this.present(actor, [reservation], new Map([[reservation.resourceId, isManager]])))[0];
  }

  async listMine(
    actor: ReservationActor,
    scope: 'upcoming' | 'past',
    status?: ReservationStatus,
  ): Promise<ReservationDto[]> {
    const rows = await this.store.listForUser(actor.userId, scope, this.clock(), status);
    return this.present(actor, rows);
  }

  async listManaged(
    actor: ReservationActor,
    filter: { resourceId?: number; status?: ReservationStatus; from?: Date; to?: Date; page: number },
  ): Promise<ManagedReservationListDto> {
    // A machine hidden from the caller answers like an unknown one, whatever they manage. `resources.update`
    // holders (`null`) see every machine.
    const roleIds = await this.access.managedResourceIds(actor);
    if (filter.resourceId !== undefined && roleIds !== null) {
      if (!(await this.visibility.canSee(actor, filter.resourceId))) {
        throw new ReservationError('RESOURCE_NOT_FOUND', 'Resource not found');
      }
    }
    const managedIds = await this.visibleManagedIds(actor, roleIds);
    // The manager pages and the frontend's "do I manage anything" probe rely on this being a 403, not an empty list.
    if (managedIds !== null && managedIds.length === 0) {
      throw new ReservationError('FORBIDDEN', 'You do not manage any resource');
    }
    let resourceIds = managedIds;
    if (filter.resourceId !== undefined) {
      if (managedIds !== null && !managedIds.includes(filter.resourceId)) {
        throw new ReservationError('FORBIDDEN', 'You do not manage this resource');
      }
      resourceIds = [filter.resourceId];
    }
    const page = Math.max(1, filter.page);
    const { items, total } = await this.store.listManaged({
      resourceIds,
      status: filter.status,
      // "Waiting for approval" includes bookings whose new time waits for it.
      alsoIds:
        filter.status === 'pending'
          ? await this.changeRequests.reservationIdsWithOpen(resourceIds, this.clock())
          : undefined,
      from: filter.from,
      to: filter.to,
      skip: (page - 1) * MANAGE_PAGE_SIZE,
      take: MANAGE_PAGE_SIZE,
    });
    const managedMap = new Map(items.map((item) => [item.resourceId, true] as const));
    return { items: await this.present(actor, items, managedMap), total, page, pageSize: MANAGE_PAGE_SIZE };
  }

  /**
   * Bookings of any status that overlap [from, to), for the reservations calendar: the caller's own (`mine`), or
   * (`all`) those of the resources they manage together with their own elsewhere. `all` is refused (403) for
   * callers who manage nothing, like the manager list.
   */
  async calendar(actor: ReservationActor, scope: 'mine' | 'all', from: Date, to: Date): Promise<CalendarDto> {
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to.getTime() <= from.getTime()) {
      throw new ReservationError('INVALID_RANGE', 'to must be after from');
    }
    if (to.getTime() - from.getTime() > MAX_AVAILABILITY_RANGE_DAYS * DAY_MS) {
      throw new ReservationError('RANGE_TOO_LARGE', `The range may span at most ${MAX_AVAILABILITY_RANGE_DAYS} days`);
    }
    const own = await this.store.listForUserInRange(actor.userId, from, to, CALENDAR_LIMIT + 1);
    if (scope === 'mine') {
      return { items: await this.present(actor, own.slice(0, CALENDAR_LIMIT)), truncated: own.length > CALENDAR_LIMIT };
    }
    const resourceIds = await this.requireManagedIds(actor);
    // Earliest first like the caller's own: a cut-off answer misses the end of the range, not its start.
    const { items: managed } = await this.store.listManaged({
      resourceIds,
      from,
      to,
      skip: 0,
      take: CALENDAR_LIMIT + 1,
      order: 'asc',
      withTotal: false,
    });
    const truncated = own.length > CALENDAR_LIMIT || managed.length > CALENDAR_LIMIT;
    const byId = new Map(
      [...managed.slice(0, CALENDAR_LIMIT), ...own.slice(0, CALENDAR_LIMIT)].map((row) => [row.id, row]),
    );
    const rows = [...byId.values()].sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
    return { items: await this.present(actor, rows, managedMap(rows, resourceIds)), truncated };
  }

  /**
   * Every booking of the managed resources that waits for a manager: pending ones that have not started and
   * confirmed ones with a requested new time (a running booking may ask for a new end). Earliest start first, at most
   * AWAITING_DECISION_LIMIT.
   */
  async awaitingDecision(actor: ReservationActor): Promise<ReservationDto[]> {
    const resourceIds = await this.requireManagedIds(actor);
    const now = this.clock();
    const { items } = await this.store.listManaged({
      resourceIds,
      status: 'pending',
      alsoIds: await this.changeRequests.reservationIdsWithOpen(resourceIds, now),
      from: now,
      skip: 0,
      take: AWAITING_DECISION_LIMIT,
      order: 'asc',
      withTotal: false,
    });
    // A pending booking that has started cannot be decided any more; the scheduler expires it shortly.
    const rows = items.filter((row) => row.status !== 'pending' || row.startTime.getTime() > now.getTime());
    return this.present(actor, rows, managedMap(rows, resourceIds));
  }

  /** The visible resources the caller manages (`null`: all); 403 when there are none. */
  private async requireManagedIds(actor: ReservationActor): Promise<number[] | null> {
    const managedIds = await this.visibleManagedIds(actor, await this.access.managedResourceIds(actor));
    if (managedIds !== null && managedIds.length === 0) {
      throw new ReservationError('FORBIDDEN', 'You do not manage any resource');
    }
    return managedIds;
  }

  /** Whether the caller manages at least one resource (drives the manager pages' visibility). */
  async managerAccess(actor: ReservationActor): Promise<{ isManager: boolean }> {
    const managedIds = await this.visibleManagedIds(actor, await this.access.managedResourceIds(actor));
    return { isManager: managedIds === null || managedIds.length > 0 };
  }

  /** Being a manager of a machine does not make it visible: only the visible ones of `managed` count. */
  private async visibleManagedIds(actor: ReservationActor, managed: number[] | null): Promise<number[] | null> {
    return managed === null ? null : this.visibility.filterVisible(actor, managed);
  }

  /**
   * Booking view of a resource over [from, to): occupying bookings (redacted), maintenance, rules and the
   * caller's permissions. Resources the caller may not see answer 404 like unknown ones. Bookings and
   * maintenance are fetched for the range widened by this resource's buffers, so everything that can
   * conflict with a booking starting and ending inside [from, to) is included (see `AvailabilityDto`).
   */
  async availability(actor: ReservationActor, resourceId: number, from: Date, to: Date): Promise<AvailabilityDto> {
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to.getTime() <= from.getTime()) {
      throw new ReservationError('INVALID_RANGE', 'to must be after from');
    }
    if (to.getTime() - from.getTime() > MAX_AVAILABILITY_RANGE_DAYS * DAY_MS) {
      throw new ReservationError('RANGE_TOO_LARGE', `The range may span at most ${MAX_AVAILABILITY_RANGE_DAYS} days`);
    }
    // Existence and visibility in one answer.
    if (!(await this.visibility.canSee(actor, resourceId))) {
      throw new ReservationError('RESOURCE_NOT_FOUND', 'Resource not found');
    }
    await this.settings.whenReady();
    const settings = this.settings.getCachedSettings(resourceId);
    const timezone = await this.globalSettings.getTimezone();
    const rules: AvailabilityDto['rules'] = {
      approvalRequired: settings.approvalRequired,
      timeStepMinutes: settings.timeStepMinutes,
      minDurationMinutes: settings.minDurationMinutes,
      maxDurationMinutes: settings.maxDurationMinutes,
      maxAdvanceDays: settings.maxAdvanceDays,
      minLeadMinutes: settings.minLeadMinutes,
      bufferBeforeMinutes: settings.bufferBeforeMinutes,
      bufferAfterMinutes: settings.bufferAfterMinutes,
      maxActiveBookingsPerUser: settings.maxActiveBookingsPerUser,
      whoCanBook: settings.whoCanBook,
      checkInEnabled: settings.checkInEnabled,
      checkInGraceMinutes: settings.checkInGraceMinutes,
      earlyCheckInMinutes: settings.earlyCheckInMinutes,
      bookableHours: settings.bookableHours as Record<string, { start: string; end: string }[]>,
    };
    if (!settings.enabled) {
      // No permission lookups for disabled resources (the booking card is hidden for them anyway).
      const canBook: CanBookResult = { allowed: false, reason: 'RESERVATIONS_DISABLED' };
      return {
        resourceId,
        enabled: false,
        timezone,
        isManager: false,
        canBook,
        rules,
        slots: 1,
        reservations: [],
        maintenance: [],
      };
    }
    const isManager = await this.access.isManager(actor, resourceId);
    const canBook = await this.canBook(actor, resourceId, settings, isManager);
    // A booking inside [from, to) blocks [start - bufferBefore, end + bufferAfter).
    const span = {
      start: new Date(from.getTime() - settings.bufferBeforeMinutes * MINUTE_MS),
      end: new Date(to.getTime() + settings.bufferAfterMinutes * MINUTE_MS),
    };
    const [slots, occupants, windows] = await Promise.all([
      this.directory.getSessionLimit(resourceId),
      this.occupancy.find({ resourceId, from: span.start, to: span.end, now: this.clock() }),
      this.context.resourceAccess.getMaintenanceWindows(resourceId, span.start, span.end),
    ]);
    const rows = await this.store.findLiveByIds([...new Set(occupants.map((occupant) => occupant.id))]);
    return {
      resourceId,
      enabled: true,
      timezone,
      isManager,
      canBook,
      rules,
      slots,
      reservations: await this.present(actor, rows, new Map([[resourceId, isManager]])),
      maintenance: windows.map((window) => ({
        startTime: window.startTime.toISOString(),
        endTime: window.endTime ? window.endTime.toISOString() : null,
      })),
    };
  }

  /**
   * `AccessService.canBook` with the already resolved manager flag (managers may always book), plus the per-user
   * cap a booking attempt would hit (`USER_BOOKING_LIMIT`), counted like the create path does.
   */
  async canBook(
    actor: ReservationActor,
    resourceId: number,
    settings: ResourceSettings,
    isManager: boolean,
  ): Promise<CanBookResult> {
    const result = await this.access.canBook(actor, resourceId, settings, isManager);
    if (!result.allowed || settings.maxActiveBookingsPerUser === 0) return result;
    const live = await this.store.countLiveForUser(undefined, actor.userId, resourceId, this.clock());
    return live >= settings.maxActiveBookingsPerUser ? { allowed: false, reason: 'USER_BOOKING_LIMIT' } : result;
  }
}
