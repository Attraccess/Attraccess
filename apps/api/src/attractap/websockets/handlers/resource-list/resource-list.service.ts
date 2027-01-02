import { OnEvent } from '@nestjs/event-emitter';
import { LICENSE_KEY_CHANGED_EVENT } from '../../../../settings/constants';
import { Inject, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ReaderRouter } from '../../reader-router';
import { ProjectsService } from '../../../../projects/projects.service';
import { ResourceFlowsExecutorService } from '../../../../resources/flows/execution/resource-flows-executor.service';
import { ResourceHealthService } from '../../../../resources/health/resource-health.service';
import { ResourceIntroducersService } from '../../../../resources/introducers/resourceIntroducers.service';
import { ResourceMaintenanceService } from '../../../../resources/maintenances/maintenance.service';
import { MaintenanceRequestService } from '../../../../resources/maintenances/maintenance-request.service';
import { SettingsService } from '../../../../settings/settings.service';
import { faultText, type ReaderClock } from '../maintenance/reader-maintenance';
import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { LicenseService } from '../../../../license/license.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { ReaderPricesService } from '../billing/reader-prices.service';
import { AttractapService } from '../../../attractap.service';
import { ReaderTimeZoneService } from '../../reader-time-zone.service';
import { WebsocketService } from '../../websocket.service';
import { AuthenticatedWebSocket } from '../../websocket.types';
import { ReaderIntroductionsService } from '../introductions/reader-introductions.service';
import { sendResourceListToSockets as sendResourceListToSocketsImplementation } from './payload';
export const DEBOUNCE_MS = 200;
const RESOURCES_CHANGED = 'resource-list.resources-changed';

@Injectable()
export class ResourceListService implements OnModuleInit {
  private readonly logger = new Logger(ResourceListService.name);

  @Inject(WebsocketService)
  private websocketService: WebsocketService;

  @Inject(AttractapService)
  private attractapService: AttractapService;

  @Inject(ResourceUsageService)
  private resourceUsageService: ResourceUsageService;

  @Inject(ResourceMaintenanceService)
  private resourceMaintenanceService: ResourceMaintenanceService;

  @Inject(ResourceHealthService)
  private resourceHealthService: ResourceHealthService;

  /** Lists the flow buttons a reader offers, the ones it presses (also those of a test waiting in the flow editor). */
  @Inject(ResourceFlowsExecutorService)
  private resourceFlowsExecutorService: ResourceFlowsExecutorService;

  @Inject(ResourceIntroducersService)
  private resourceIntroducersService: ResourceIntroducersService;

  @Inject(UsersService)
  private usersService: UsersService;

  @Inject(RbacService)
  private rbacService: RbacService;

  @Inject(ProjectsService)
  private projectsService: ProjectsService;

  @Inject(LicenseService)
  private licenseService: LicenseService;

  @Inject(ResourceListVisibilityService)
  private listVisibility: ResourceListVisibilityService;

  @Inject(ReaderIntroductionsService)
  private readerIntroductions: ReaderIntroductionsService;

  @Inject(ReaderPricesService)
  private prices: ReaderPricesService;

  @Inject(ReaderTimeZoneService)
  private readerTimeZone: ReaderTimeZoneService;

  @Inject(MaintenanceRequestService)
  private maintenanceRequestService: MaintenanceRequestService;

  @Inject(SettingsService)
  private settingsService: SettingsService;

  @Optional()
  @Inject(ReaderRouter)
  private readerRouter?: ReaderRouter;

  private resourceListRevision = 0;

  /** Readers on other API instances get the lists of changes made here (ATT-1163). */
  onModuleInit(): void {
    this.readerRouter?.on(RESOURCES_CHANGED, (resourceIds: number[]) => this.scheduleSendsFor(resourceIds));
  }

  private readonly pendingSends = new Map<number, { timer: ReturnType<typeof setTimeout>; resourceIds: Set<number> }>();

  public async sendResourceList(readerId: number, resourceIds?: Set<number>) {
    const sockets = Array.from(this.websocketService.sockets.values()).filter((socket) => socket.readerId === readerId);
    if (sockets.length === 0) {
      return;
    }

    if (resourceIds) {
      await this.sendResourceListToSockets(sockets, { resourceIds });
    } else {
      // This full list is read after the changes a pending debounced send waits for, so that send would repeat it.
      this.cancelPendingSend(readerId);
      await this.sendResourceListToSockets(sockets);
    }
  }

  /**
   * Every reader connected to this instance gets a fresh list. Raised on every instance when the license or a module
   * switch changes: lists show maintenance and prices only with their module.
   */
  @OnEvent(LICENSE_KEY_CHANGED_EVENT)
  public sendResourceListToAllLocalReaders(): void {
    const readerIds = new Set([...this.websocketService.sockets.values()].map((socket) => socket.readerId));
    for (const readerId of readerIds) {
      void this.sendResourceList(readerId).catch((error) =>
        this.logger.warn(`Failed to send the resource list to reader ${readerId}: ${error.message}`),
      );
    }
  }

  public sendResourceListToReadersWithResources(resourceIds: number[]): void {
    if (resourceIds.length === 0) {
      return;
    }
    if (this.readerRouter)
      this.readerRouter.everywhere(RESOURCES_CHANGED, resourceIds, () => this.scheduleSendsFor(resourceIds));
    else this.scheduleSendsFor(resourceIds);
  }

  /** Like {@link sendResourceListToReadersWithResources}, for this instance's readers only. */
  public sendResourceListToLocalReadersWithResources(resourceIds: number[]): void {
    if (resourceIds.length > 0) this.scheduleSendsFor(resourceIds);
  }

  /** Debounced lists for this instance's readers. */
  private scheduleSendsFor(resourceIds: number[]): void {
    const readerIds = new Set<number>();
    for (const socket of this.websocketService.sockets.values()) {
      readerIds.add(socket.readerId);
    }

    for (const readerId of readerIds) {
      this.scheduleSend(readerId, resourceIds);
    }
  }

  private scheduleSend(readerId: number, resourceIds: number[]): void {
    const pending = this.pendingSends.get(readerId);
    if (pending) {
      resourceIds.forEach((resourceId) => pending.resourceIds.add(resourceId));
      return;
    }

    const pendingResourceIds = new Set(resourceIds);
    const timer = setTimeout(() => {
      this.pendingSends.delete(readerId);
      this.sendResourceList(readerId, pendingResourceIds).catch((err) => {
        this.logger.error(`Failed to send debounced resource list to reader ${readerId}`, err);
      });
    }, DEBOUNCE_MS);

    this.pendingSends.set(readerId, { timer, resourceIds: pendingResourceIds });
  }

  private cancelPendingSend(readerId: number): void {
    const pending = this.pendingSends.get(readerId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingSends.delete(readerId);
  }

  public async sendResourceListToSocket(
    socket: AuthenticatedWebSocket,
    onlyIfResourceMatches?: { resourceIds?: Set<number>; requestId?: number },
  ) {
    await this.sendResourceListToSockets([socket], onlyIfResourceMatches);
  }

  private async sendResourceListToSockets(
    sockets: AuthenticatedWebSocket[],
    onlyIfResourceMatches?: { resourceIds?: Set<number>; requestId?: number },
  ) {
    // A BLE Bridge has no NFC and serves no resource.
    sockets = sockets.filter((socket) => socket.state?.nfc !== false);
    if (sockets.length === 0) return;
    const getContextOwner = () => this;
    return sendResourceListToSocketsImplementation(
      {
        get resourceListRevision() {
          return getContextOwner().resourceListRevision;
        },
        set resourceListRevision(value: ResourceListService['resourceListRevision']) {
          getContextOwner().resourceListRevision = value;
        },
        get attractapService() {
          return getContextOwner().attractapService;
        },
        set attractapService(value: ResourceListService['attractapService']) {
          getContextOwner().attractapService = value;
        },
        get resourceIntroducersService() {
          return getContextOwner().resourceIntroducersService;
        },
        set resourceIntroducersService(value: ResourceListService['resourceIntroducersService']) {
          getContextOwner().resourceIntroducersService = value;
        },
        get readerTimeZone() {
          return getContextOwner().readerTimeZone;
        },
        get resourceHealthService() {
          return getContextOwner().resourceHealthService;
        },
        set resourceHealthService(value: ResourceListService['resourceHealthService']) {
          getContextOwner().resourceHealthService = value;
        },
        get resourceUsageService() {
          return getContextOwner().resourceUsageService;
        },
        set resourceUsageService(value: ResourceListService['resourceUsageService']) {
          getContextOwner().resourceUsageService = value;
        },
        get resourceMaintenanceService() {
          return getContextOwner().resourceMaintenanceService;
        },
        set resourceMaintenanceService(value: ResourceListService['resourceMaintenanceService']) {
          getContextOwner().resourceMaintenanceService = value;
        },
        get resourceFlowsExecutorService() {
          return getContextOwner().resourceFlowsExecutorService;
        },
        set resourceFlowsExecutorService(value: ResourceListService['resourceFlowsExecutorService']) {
          getContextOwner().resourceFlowsExecutorService = value;
        },
        buildHealthReason: getContextOwner().buildHealthReason.bind(getContextOwner()),
        get usersService() {
          return getContextOwner().usersService;
        },
        set usersService(value: ResourceListService['usersService']) {
          getContextOwner().usersService = value;
        },
        get rbacService() {
          return getContextOwner().rbacService;
        },
        set rbacService(value: ResourceListService['rbacService']) {
          getContextOwner().rbacService = value;
        },
        get projectsService() {
          return getContextOwner().projectsService;
        },
        get licenseService() {
          return getContextOwner().licenseService;
        },
        get listVisibility() {
          return getContextOwner().listVisibility;
        },
        get maintenanceRequestService() {
          return getContextOwner().maintenanceRequestService;
        },
        readerLanguage: getContextOwner().readerLanguage.bind(getContextOwner()),
        get readerIntroductions() {
          return getContextOwner().readerIntroductions;
        },
        get prices() {
          return getContextOwner().prices;
        },
        logger: getContextOwner().logger,
      },
      sockets,
      onlyIfResourceMatches,
    );
  }

  private buildHealthReason(
    unhealthyEntries: { identifier: string; reason: string | null }[],
    language?: ReaderClock['language'],
  ): string {
    return unhealthyEntries.map((entry) => faultText(entry, language)).join('\n');
  }

  /** The language a reader shows: the card holder's, or the reader default while nobody is signed in. */
  private async readerLanguage(locale?: string | null): Promise<'en' | 'de'> {
    return this.settingsService.resolveLanguage(locale);
  }
}
