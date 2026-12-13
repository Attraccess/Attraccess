import {
  ResourceHealthStatus,
  type ResourceHealthRecord,
  type ResourceMaintenanceRecord,
  type ResourceMaintenanceRequestRecord,
} from '@attraccess/application-models';
import { formatUserDisplayName } from '@attraccess/shared';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LicenseService } from '../../../../license/license.service';
import { ResourceHealthService } from '../../../../resources/health/resource-health.service';
import { ResolveMaintenanceRequestAction } from '../../../../resources/maintenances/dtos/resolve-maintenance-request.dto';
import { MaintenanceAlreadyActiveError } from '../../../../resources/maintenances/errors/maintenance-already-active.error';
import { MaintenanceAlreadyFinishedError } from '../../../../resources/maintenances/errors/maintenance-already-finished.error';
import { MaintenanceRequestAlreadyResolvedError } from '../../../../resources/maintenances/errors/maintenance-request-already-resolved.error';
import { isMaintenanceLicensed } from '../../../../resources/maintenances/maintenance-license';
import { MaintenanceRequestService } from '../../../../resources/maintenances/maintenance-request.service';
import { ResourceMaintenanceService } from '../../../../resources/maintenances/maintenance.service';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { SettingsService } from '../../../../settings/settings.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { ReaderTimeZoneService } from '../../reader-time-zone.service';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import { StartReaderMaintenanceDto } from './start-reader-maintenance.dto';
import {
  MAX_DATABASE_ID,
  MAX_READER_TEXT_CHARS,
  detailedFault,
  detailedMaintenance,
  faultText,
  shorten,
  type ReaderClock,
} from './reader-maintenance';

/** Reports per page: what the list on the reader shows without scrolling. */
export const READER_REPORTS_PER_PAGE = 4;
/** The reader keeps a bounded number of entries in memory. */
const MAX_READER_MAINTENANCES = 8;
const MAX_READER_FAULTS = 10;
const MAX_REPORT_PREVIEW_CHARS = 80;

/**
 * A reader that got no answer sends the action again. Within this time the same person's finished action answers the
 * repetition with success instead of telling them that somebody else was faster.
 */
export const REPEATED_ACTION_WINDOW_MS = 2 * 60_000;

const isRecent = (at: Date | string | null | undefined): boolean =>
  at != null && Date.now() - new Date(at).getTime() <= REPEATED_ACTION_WINDOW_MS;

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

const isId = (value: unknown): value is number => isPositiveInteger(value) && value <= MAX_DATABASE_ID;

/** An error answer of the reader protocol. */
class Refusal extends Error {}

interface Access {
  /** The permission that manages the maintenance of the resource (clearing a fault needs nothing else). */
  manage: boolean;
  license: boolean;
}

interface Request {
  resourceId: number;
  userId: number;
  payload: Record<string, unknown>;
  socket: AuthenticatedWebSocket;
}

/**
 * Maintenance at the reader (capabilities.maintenance): the same services, permissions, visibility and license as the
 * web routes, checked again for every event. The flags in the resource list only decide what the reader shows.
 */
@Injectable()
export class AttractapMaintenanceHandler {
  private readonly logger = new Logger(AttractapMaintenanceHandler.name);

  @Inject(ResourceActionGuard)
  private resourceActionGuard: ResourceActionGuard;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  @Inject(ResourceMaintenanceService)
  private maintenances: ResourceMaintenanceService;

  @Inject(MaintenanceRequestService)
  private requests: MaintenanceRequestService;

  @Inject(ResourceHealthService)
  private health: ResourceHealthService;

  @Inject(LicenseService)
  private licenseService: LicenseService;

  @Inject(ResourceListVisibilityService)
  private listVisibility: ResourceListVisibilityService;

  @Inject(RbacService)
  private rbacService: RbacService;

  @Inject(UsersService)
  private usersService: UsersService;

  @Inject(SettingsService)
  private settingsService: SettingsService;

  @Inject(ReaderTimeZoneService)
  private readerTimeZone: ReaderTimeZoneService;

  /** For every signed-in person: the list already shows everybody the shortened reason. Faults carry their ids. */
  public handleDetails(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.MAINTENANCE_DETAILS;
    return this.handle(socket, data, type, { manage: false, license: false }, async (request) => {
      const clock = await this.clockFor(request);
      const [active, faults] = await Promise.all([
        this.maintenances.getActiveMaintenances([request.resourceId]),
        this.faultsOf(request.resourceId),
      ]);
      return {
        maintenances: active.slice(0, MAX_READER_MAINTENANCES).map((entry) => detailedMaintenance(entry, clock)),
        faults: faults.slice(0, MAX_READER_FAULTS).map((fault) => detailedFault(fault, clock)),
      };
    });
  }

  public handleStart(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.START_MAINTENANCE;
    return this.handle(socket, data, type, { manage: true, license: true }, async (request) => {
      const { resourceId, userId, payload } = request;
      const dto = plainToInstance(StartReaderMaintenanceDto, {
        reason: payload.reason,
        expectedDurationMinutes: payload.expectedDurationMinutes,
        reportId: payload.reportId,
      });
      const [invalid] = await validate(dto);
      if (invalid) throw new Refusal(invalid.property === 'reason' ? 'INVALID_REASON' : 'INVALID_PARAMS');
      const reason = dto.reason?.trim() || undefined;
      const { expectedDurationMinutes, reportId } = dto;
      try {
        if (reportId != null) {
          // Without a reason the report keeps its full text: the reader cannot edit texts of that length.
          await this.requests.resolveRequest(resourceId, reportId, userId, ResolveMaintenanceRequestAction.CONVERT, {
            reason,
            expectedDurationMinutes,
            onlyWithoutActiveMaintenance: true,
          });
        } else {
          await this.maintenances.startMaintenanceNow(resourceId, { reason, expectedDurationMinutes }, userId);
        }
      } catch (error) {
        if (!(await this.repeatsOwnStart(error, request, dto, reason))) throw error;
      }
      return {};
    });
  }

  public handleFinish(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.FINISH_MAINTENANCE;
    return this.handle(socket, data, type, { manage: true, license: true }, async (request) => {
      const { resourceId, userId, payload } = request;
      const { maintenanceId } = payload;
      if (!isId(maintenanceId)) throw new Refusal('INVALID_PARAMS');
      const maintenance = await this.maintenances.getMaintenanceById(maintenanceId);
      if (maintenance.resourceId !== resourceId) throw new NotFoundException();
      try {
        await this.maintenances.finishMaintenance(maintenanceId, { userId });
      } catch (error) {
        if (!(error instanceof MaintenanceAlreadyFinishedError)) throw error;
        const finished = await this.maintenances.getMaintenanceById(maintenanceId);
        if (finished.completedByUser?.id !== userId || !isRecent(finished.completedAt)) throw error;
      }
      return this.stillBlocking(request);
    });
  }

  public handleReports(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.MAINTENANCE_REPORTS;
    return this.handle(socket, data, type, { manage: true, license: true }, async (request) => {
      const page = isId(request.payload.page) ? request.payload.page : 1;
      const reports = await this.requests.listRequests(request.resourceId, { page, limit: READER_REPORTS_PER_PAGE });
      return {
        page,
        total: reports.total,
        limit: READER_REPORTS_PER_PAGE,
        reports: reports.data.map((report) => this.reportFor(request, report, MAX_REPORT_PREVIEW_CHARS)),
      };
    });
  }

  public handleReport(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.MAINTENANCE_REPORT;
    return this.handle(socket, data, type, { manage: true, license: true }, async (request) => {
      const { reportId } = request.payload;
      if (!isId(reportId)) throw new Refusal('INVALID_PARAMS');
      const report = await this.requests.getRequestById(reportId);
      if (report.resourceId !== request.resourceId) throw new NotFoundException();
      if (report.resolvedAt) throw new MaintenanceRequestAlreadyResolvedError();
      return { report: this.reportFor(request, report, MAX_READER_TEXT_CHARS) };
    });
  }

  public handleDismissReport(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.DISMISS_MAINTENANCE_REPORT;
    return this.handle(socket, data, type, { manage: true, license: true }, async ({ resourceId, userId, payload }) => {
      const { reportId } = payload;
      if (!isId(reportId)) throw new Refusal('INVALID_PARAMS');
      try {
        await this.requests.resolveRequest(resourceId, reportId, userId, ResolveMaintenanceRequestAction.DISMISS);
      } catch (error) {
        if (!(error instanceof MaintenanceRequestAlreadyResolvedError)) throw error;
        const report = await this.requests.getRequestById(reportId);
        const dismissedBefore = !report.resultingMaintenance && report.resolvedByUser?.id === userId;
        if (!dismissedBefore || !isRecent(report.resolvedAt)) throw error;
      }
      return { openReports: (await this.requests.getOpenRequests([resourceId])).get(resourceId)?.count ?? 0 };
    });
  }

  /** Needs no license, as on the web. */
  public handleClearFault(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const type = AttractapEventType.CLEAR_RESOURCE_FAULT;
    return this.handle(socket, data, type, { manage: true, license: false }, async (request) => {
      const { resourceId, userId, payload } = request;
      const { faultId } = payload;
      if (!isId(faultId)) throw new Refusal('INVALID_PARAMS');
      // A subsystem that reported itself healthy again keeps its entry: that is no fault any more.
      if (!(await this.faultsOf(resourceId)).some((fault) => fault.id === faultId))
        throw new Refusal('FAULT_NOT_FOUND');
      try {
        await this.health.clearEntry(resourceId, faultId, { id: userId, authenticationMethod: null });
      } catch (error) {
        throw error instanceof NotFoundException ? new Refusal('FAULT_NOT_FOUND') : error;
      }
      return this.stillBlocking(request);
    });
  }

  /** Checks who asks for what, runs the action and answers its result or an error code; both echo the request id. */
  private async handle(
    socket: AuthenticatedWebSocket,
    data: AttractapEvent['data'],
    type: AttractapEventType,
    access: Access,
    action: (request: Request) => Promise<Record<string, unknown>>,
  ): Promise<void> {
    // The reader may end its login (READER_SESSION_ENDED) while this runs: act for the user who asked.
    const userId = socket.state.verifiedUserId;
    const payload = (data.payload ?? {}) as Record<string, unknown>;
    const resourceId = payload.resourceId as number;
    const requestId = payload.requestId as number;
    this.cardSessions.resume(socket, payload.cardSessionId, userId);

    if (!(await this.resourceActionGuard.validateResourceAction(socket, resourceId, type, requestId))) return;

    let result: Record<string, unknown>;
    try {
      if (access.manage) await this.requireManager(userId, resourceId, access.license);
      result = { success: true, resourceId, ...(await action({ resourceId, userId, payload, socket })) };
    } catch (error) {
      result = { resourceId, error: this.errorCode(error, type) };
    }
    // Reports and names must not reach a reader somebody else uses by now.
    if (socket.state.verifiedUserId !== userId && result.success) {
      result = { success: true, resourceId };
    }
    await socket.sendMessage(
      new AttractapEvent(type, { ...result, ...(isPositiveInteger(requestId) ? { requestId } : {}) }),
    );
  }

  private async requireManager(userId: number, resourceId: number, license: boolean): Promise<void> {
    if (license && !(await isMaintenanceLicensed(this.licenseService))) throw new Refusal('MAINTENANCE_NOT_LICENSED');
    const effectivePermissions = await this.rbacService.getEffectivePermissions(userId);
    // The web routes answer 404 for a machine the user may not see; so does the reader.
    if (!(await this.listVisibility.canSee({ id: userId, effectivePermissions }, resourceId))) {
      throw new Refusal('RESOURCE_NOT_FOUND');
    }
    const access = await this.maintenances.getMaintenanceManagedResourceIds(
      { id: userId },
      [resourceId],
      effectivePermissions,
    );
    if (!access.has(resourceId)) throw new Refusal('MAINTENANCE_NOT_ALLOWED');
  }

  private errorCode(error: unknown, type: AttractapEventType): string {
    if (error instanceof Refusal) return error.message;
    if (error instanceof MaintenanceAlreadyActiveError) return 'MAINTENANCE_ALREADY_ACTIVE';
    if (error instanceof MaintenanceAlreadyFinishedError) return 'MAINTENANCE_ALREADY_FINISHED';
    if (error instanceof MaintenanceRequestAlreadyResolvedError) return 'MAINTENANCE_REPORT_RESOLVED';
    if (error instanceof NotFoundException) {
      return type === AttractapEventType.FINISH_MAINTENANCE
        ? 'MAINTENANCE_ALREADY_FINISHED'
        : 'MAINTENANCE_REPORT_RESOLVED';
    }
    this.logger.error(`${type} failed: ${(error as Error).message}`, (error as Error).stack);
    return 'REQUEST_FAILED';
  }

  /**
   * Whether the refusal only says that this very start already happened. With another reason or duration it is no
   * repetition: the person would believe that their change was taken.
   */
  private async repeatsOwnStart(
    error: unknown,
    { resourceId, userId }: Request,
    { reportId, expectedDurationMinutes }: StartReaderMaintenanceDto,
    reason: string | undefined,
  ): Promise<boolean> {
    const isSame = (started: ResourceMaintenanceRecord, expectedReason: string | undefined) => {
      const minutes = started.endTime ? (started.endTime.getTime() - started.startTime.getTime()) / 60_000 : 0;
      return (started.reason ?? undefined) === expectedReason && minutes === (expectedDurationMinutes ?? 0);
    };
    if (reportId != null) {
      // The maintenance is found first while the report of the first request is still being resolved.
      const started =
        error instanceof MaintenanceRequestAlreadyResolvedError || error instanceof MaintenanceAlreadyActiveError;
      if (!started) return false;
      const report = await this.requests.getRequestById(reportId);
      const maintenance = report.resultingMaintenance;
      return (
        !!maintenance &&
        report.resolvedByUser?.id === userId &&
        isRecent(report.resolvedAt) &&
        isSame(maintenance, reason ?? report.reason)
      );
    }
    if (!(error instanceof MaintenanceAlreadyActiveError)) return false;
    const active = await this.maintenances.getActiveMaintenances([resourceId]);
    return active.some(
      (entry) => entry.createdByUser?.id === userId && isRecent(entry.startTime) && isSame(entry, reason),
    );
  }

  /** What keeps the machine blocked after an action, for the success screen. */
  private async stillBlocking({ resourceId, userId }: Request) {
    const [active, faults] = await Promise.all([
      this.maintenances.getActiveMaintenances([resourceId]),
      this.faultsOf(resourceId),
    ]);
    return {
      activeMaintenances: active.length,
      remainingFaults: faults.length,
      ...(faults.length > 0 ? { firstFault: shorten(faultText(faults[0], await this.languageOf(userId)), 120) } : {}),
    };
  }

  private async faultsOf(resourceId: number): Promise<ResourceHealthRecord[]> {
    const entries = await this.health.listForResource(resourceId);
    return entries.filter((entry) => entry.status === ResourceHealthStatus.UNHEALTHY);
  }

  private reportFor({ socket }: Request, report: ResourceMaintenanceRequestRecord, maxChars: number) {
    return {
      id: report.id,
      text: shorten(report.reason, maxChars),
      reporter: report.createdByUser ? formatUserDisplayName(report.createdByUser) : '',
      createdAt: report.createdAt.toISOString(),
      createdAtUtcOffsetMinutes: this.readerTimeZone.readerUtcOffsetMinutes(socket.readerId, report.createdAt),
    };
  }

  private async languageOf(userId: number): Promise<ReaderClock['language']> {
    const user = await this.usersService.findOne({ id: userId });
    return this.settingsService.resolveLanguage(user?.locale);
  }

  private async clockFor({ socket, userId }: Request): Promise<ReaderClock> {
    return {
      now: new Date(),
      offsetMinutes: (at) => this.readerTimeZone.readerUtcOffsetMinutes(socket.readerId, at),
      language: await this.languageOf(userId),
    };
  }
}
