import {
  ResourceFlowNodeType,
  ResourceHealthStatus,
  ResourceIntroducerType,
  ResourceType,
  SupervisionMode,
} from '@attraccess/application-models';
import { formatUserDisplayName } from '@attraccess/shared';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../../websocket.types';
import { getSessionCapacity } from '../../../../resources/usage/sessions/active-usage';
import { isBillingLicensed } from '../../../../billing/billing-license';
import { isMaintenanceLicensed } from '../../../../resources/maintenances/maintenance-license';
import { deriveResourceStatus } from '../../../../resources/status/resource-status';
import { readerListPrice } from '../billing/reader-prices.service';
import { resourceImageVersion } from '../../../reader-images/resource-reader-images.service';
import { hasReaderDocumentation } from '../documentation/documentation.handler';
import { listedMaintenance, listedManagement, type ReaderClock } from '../maintenance/reader-maintenance';
import type { KnownGroups } from '../introductions/reader-introductions.service';
import type { ResourceListService } from './resource-list.service';
import { MAX_MESSAGE_BYTES } from '../../../security/session-framing';
import { OwnSessionsElsewhere } from './own-sessions-elsewhere';
import { ReaderSessionSource, toReaderSession } from './reader-session';

export interface ResourceListServiceResourceListPayloadContext {
  resourceListRevision: ResourceListService['resourceListRevision'];
  attractapService: ResourceListService['attractapService'];
  resourceIntroducersService: ResourceListService['resourceIntroducersService'];
  resourceHealthService: ResourceListService['resourceHealthService'];
  resourceUsageService: ResourceListService['resourceUsageService'];
  resourceMaintenanceService: ResourceListService['resourceMaintenanceService'];
  resourceFlowsService: ResourceListService['resourceFlowsService'];
  buildHealthReason: ResourceListService['buildHealthReason'];
  usersService: ResourceListService['usersService'];
  readerTimeZone: ResourceListService['readerTimeZone'];
  rbacService: ResourceListService['rbacService'];
  projectsService: ResourceListService['projectsService'];
  licenseService: ResourceListService['licenseService'];
  listVisibility: ResourceListService['listVisibility'];
  maintenanceRequestService: ResourceListService['maintenanceRequestService'];
  readerLanguage: ResourceListService['readerLanguage'];
  readerIntroductions: ResourceListService['readerIntroductions'];
  prices: ResourceListService['prices'];
  logger: ResourceListService['logger'];
}
type ReaderSession = ReturnType<typeof toReaderSession> & { canManage?: boolean };

/** Readers list at most this many sessions (firmware MAX_LISTED_SESSIONS); activeSessionCount stays exact. */
export const MAX_LISTED_READER_SESSIONS = 16;

/** The card holder's own session first, then the others earliest first, capped for the reader's memory. */
function listedReaderSessions(
  sessions: ReaderSessionSource[],
  offsetMinutes: (at: Date) => number,
  own?: ReaderSessionSource,
  mayManage?: (session: ReaderSessionSource) => boolean,
): ReaderSession[] {
  const ordered = own ? [own, ...sessions.filter((session) => session !== own)] : sessions;
  return ordered.slice(0, MAX_LISTED_READER_SESSIONS).map((session) => ({
    ...toReaderSession(session, offsetMinutes),
    ...(mayManage?.(session) ? { canManage: true } : {}),
  }));
}

/**
 * What a reader needs to offer a project switch of the card holder's own running session: the project it is booked
 * to. Not offered to somebody who has neither that nor any project to switch to.
 */
async function projectSwitchOffer(
  context: ResourceListServiceResourceListPayloadContext,
  userId: number,
  own: ReaderSessionSource,
) {
  const projectId = own.projectId ?? null;
  if (projectId === null && !(await context.projectsService.getTotalCount(userId, { search: '' }))) return {};
  return {
    canSwitchProject: true,
    ownProjectId: projectId,
    ownProjectName: own.project?.name ?? null,
    // The running record continues a split: moving it as a whole leaves the earlier parts where they are.
    ownSessionContinued: own.previousUsageId != null,
  };
}

/** The prices of the listed machines, or null when billing is not licensed. */
async function loadBilling(
  context: Pick<ResourceListServiceResourceListPayloadContext, 'licenseService' | 'prices'>,
  resources: { id: number; type: ResourceType }[],
) {
  if (!(await isBillingLicensed(context.licenseService))) return null;
  const [currency, prices] = await Promise.all([context.prices.currency(), context.prices.pricesOf(resources)]);
  return { currency, prices };
}

/** Room for the event around the list within one frame of the reader's connection. */
const MAX_LIST_BYTES = MAX_MESSAGE_BYTES - 1024;

/**
 * A list larger than one frame would close the reader's connection, at every sign-in again. Machines with very many
 * sessions then name fewer of them; `activeSessionCount` stays exact and the reader shows the rest as "+N".
 */
export function withinFrameLimit<T extends { resources: { activeUsageSessions: unknown[] }[] }>(payload: T): T {
  let fitted = payload;
  for (
    let listed = MAX_LISTED_READER_SESSIONS / 2;
    listed >= 1 && Buffer.byteLength(JSON.stringify(fitted)) > MAX_LIST_BYTES;
    listed /= 2
  ) {
    fitted = {
      ...payload,
      resources: payload.resources.map((resource) => ({
        ...resource,
        activeUsageSessions: resource.activeUsageSessions.slice(0, listed),
      })),
    };
  }
  return fitted;
}

/** What a reader offers beyond the basics; a list carries the fields of an offer only for a reader that has it. */
interface ReaderOffers {
  projectSwitch: boolean;
  documentation: boolean;
  introductions: boolean;
  maintenance: boolean;
  billing: boolean;
  sessionOverview: boolean;
}

function readerOffers({ state }: AuthenticatedWebSocket): ReaderOffers {
  return {
    projectSwitch: state.projectSwitch === true,
    documentation: state.documentation === true,
    introductions: state.introductions === true,
    maintenance: state.maintenance === true,
    billing: state.billing === true,
    sessionOverview: state.sessionOverview === true,
  };
}

/** What the card holder may do with other people's sessions on a machine. */
async function otherSessionsAccess(
  { resourceIntroducersService }: ResourceListServiceResourceListPayloadContext,
  resource: Parameters<typeof getSessionCapacity>[0] & { id: number },
  activeSessions: ReaderSessionSource[],
  { userId, canManageResource, showsOverview }: { userId: number; canManageResource: boolean; showsOverview: boolean },
) {
  const othersUseIt = activeSessions.some((session) => session.userId !== userId);
  // The "Other sessions" entry of a shared machine stays visible while nobody uses it.
  const isShared = showsOverview && getSessionCapacity(resource, activeSessions.length).maxParallelSessions > 1;
  // Same rule endSession applies to ending somebody else's chosen session. Only looked up where it matters, so
  // idle single-session resources cost no extra query per card.
  const maintains =
    canManageResource ||
    ((othersUseIt || isShared) && (await resourceIntroducersService.canMaintain(resource.id, userId, true)));
  return {
    maintains,
    canEndOtherSessions: canManageResource || (othersUseIt && maintains),
    // Per session, because the supervisor of a supervised session may end that one and no other.
    mayManage: showsOverview
      ? (session: ReaderSessionSource) =>
          session.userId !== userId && (maintains || session.supervisorUserId === userId)
      : undefined,
  };
}

/** Asking for an introduction for whoever has none, granting them for whoever may. */
async function introductionOffer(
  { readerIntroductions }: ResourceListServiceResourceListPayloadContext,
  readerId: number,
  user: { id: number; effectivePermissions: Set<string> },
  resourceId: number,
  { visible, hasIntroduction, knownGroups }: { visible: boolean; hasIntroduction: boolean; knownGroups: KnownGroups },
) {
  const [introductionRequest, introductionManagement] = await Promise.all([
    hasIntroduction ? null : readerIntroductions.requestInfo(readerId, user, resourceId, visible),
    readerIntroductions.managementInfo(user, resourceId, knownGroups),
  ]);
  return {
    ...(introductionRequest ? { introductionRequest } : {}),
    ...(introductionManagement ? { introductionManagement } : {}),
  };
}

/**
 * Readers keep only the first this many resources of the list (firmware API::MAX_RESOURCES in
 * src/api/api_types.hpp) and drop the rest, so the surplus is never sent.
 */
export const MAX_READER_RESOURCES = 10;

/** What a reader lists: its resources by name, up to {@link MAX_READER_RESOURCES}. */
export function listedReaderResources<T extends { name: string }>(attached: T[]): T[] {
  return [...attached].sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX_READER_RESOURCES);
}

export async function sendResourceListToSockets(
  context: ResourceListServiceResourceListPayloadContext,
  sockets: AuthenticatedWebSocket[],
  onlyIfResourceMatches?: { resourceIds?: Set<number>; requestId?: number },
) {
  const revision = ++context.resourceListRevision;
  const readerId = sockets[0].readerId;
  const offsetMinutes = (at: Date) => context.readerTimeZone.readerUtcOffsetMinutes(readerId, at);
  const reader = await context.attractapService.findReaderById(sockets[0].readerId);
  if (!reader) {
    throw new Error(`Reader not found: ${sockets[0].readerId}`);
  }

  const attachedResources = [...reader.resources].sort((a, b) => a.name.localeCompare(b.name));

  const elsewhere = new OwnSessionsElsewhere(
    context,
    new Set(attachedResources.map((resource) => resource.id)),
    offsetMinutes,
  );

  // Matched against every attached resource: a rename can move a resource into or out of the listed ones.
  const resourceIdsToMatch = onlyIfResourceMatches?.resourceIds;
  if (resourceIdsToMatch?.size) {
    if (!attachedResources.some((resource) => resourceIdsToMatch.has(resource.id))) {
      // A machine elsewhere only concerns the connections whose card holder uses or used it.
      sockets = await elsewhere.affectedSockets(sockets, resourceIdsToMatch);
      if (sockets.length === 0) return;
    }
  }

  const resources = listedReaderResources(reader.resources);

  const resourceIds = resources.map((resource) => resource.id);
  const [introducersByResourceId, healthMap, activeSessionMap, activeMaintenanceIds, flowButtonMap] = await Promise.all(
    [
      context.resourceIntroducersService.getManyForResources(resourceIds, ResourceIntroducerType.INTRODUCER),
      context.resourceHealthService.listForResources(resourceIds),
      context.resourceUsageService.getActiveSessions(resourceIds),
      context.resourceMaintenanceService.getActiveMaintenanceResourceIds(resourceIds),
      context.resourceFlowsService.getNodesForResources(resourceIds, ResourceFlowNodeType.INPUT_BUTTON),
    ],
  );

  const requestId = onlyIfResourceMatches?.requestId;
  const resourceListPayload = {
    revision,
    ...(Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {}),
    readerName: reader.name,
    ledBrightness: reader.ledBrightness,
    resources: resources.map((resource) => {
      const healthEntries = healthMap.get(resource.id) ?? [];
      const unhealthyEntries = healthEntries.filter((entry) => entry.status === ResourceHealthStatus.UNHEALTHY);
      const activeSessions = activeSessionMap.get(resource.id) ?? [];
      // Newest session; personalised below to the authenticated user's own session when they have one.
      const activeUsageSession = activeSessions[activeSessions.length - 1] ?? null;
      const capacity = getSessionCapacity(resource, activeSessions.length);
      const flowNodes = flowButtonMap.get(resource.id) ?? [];
      const isUnderMaintenance = activeMaintenanceIds.has(resource.id);

      return {
        id: resource.id,
        name: resource.name,
        type: resource.type,
        separateUnlockAndUnlatch: resource.separateUnlockAndUnlatch,
        // Doors only; old firmware ignores it and shows unlock, which the API takes as the Open of the door.
        accessOnly: resource.type === ResourceType.Door && resource.accessOnly === true,
        description: resource.description,
        allowTakeOver: resource.allowTakeOver,
        // Machines only. A reader with capabilities.sessionDuration asks for the estimate; others ignore these.
        requireSessionDurationEstimate:
          resource.type === ResourceType.Machine && resource.requireSessionDurationEstimate,
        maxSessionDurationMinutes: resource.type === ResourceType.Machine ? resource.maxSessionDurationMinutes : null,
        introducers: (introducersByResourceId.get(resource.id) ?? []).flatMap((introducer) =>
          introducer.user ? [introducer.user.username] : [],
        ),
        introducerDisplayNames: (introducersByResourceId.get(resource.id) ?? []).flatMap((introducer) =>
          introducer.user ? [formatUserDisplayName(introducer.user)] : [],
        ),
        isUnderMaintenance,
        // What the reader's picture cache is keyed by; empty without a picture. Older firmware ignores it.
        imageVersion: resourceImageVersion(resource.imageFilename),
        isHealthy: unhealthyEntries.length === 0,
        healthReason: context.buildHealthReason(unhealthyEntries),
        // The one status rule of the web badges and the SCADA feed, from the same facts as the fields around it.
        // Not personalised: the reader shows activity to everyone at it. Older firmware ignores the field.
        status: deriveResourceStatus({
          inMaintenance: isUnderMaintenance,
          outOfOrder: unhealthyEntries.length > 0,
          activeSessionCount: activeSessions.length,
        }),
        maxParallelSessions: capacity.maxParallelSessions,
        activeSessionCount: capacity.activeSessionCount,
        // Personalised per card: free slot and no session of one's own.
        canStart: !capacity.isFull,
        activeUsageSession: activeUsageSession ? toReaderSession(activeUsageSession, offsetMinutes) : null,
        ownUsageSession: null as ReaderSession | null,
        activeUsageSessions: listedReaderSessions(activeSessions, offsetMinutes),
        flowButtons: flowNodes.map((node) => ({ id: node.id, label: node.data.label || node.id })),
      };
    }),
  };
  // Only for readers that show it (capabilities.maintenance); older firmware keeps its list as it was. Everybody at
  // the reader sees the reason and the expected end, like the status itself.
  const anyShowsMaintenance = sockets.some((socket) => socket.state.maintenance === true);
  const activeMaintenances = anyShowsMaintenance
    ? await context.resourceMaintenanceService.getActiveMaintenances([...activeMaintenanceIds])
    : [];
  const withMaintenance = <T extends { id: number; healthReason: string }>(
    listed: T[],
    language: ReaderClock['language'],
  ) => {
    const clock = { now: new Date(), offsetMinutes, language };
    return listed.map((entry) => {
      const faults = (healthMap.get(entry.id) ?? []).filter((fault) => fault.status === ResourceHealthStatus.UNHEALTHY);
      const resource = { ...entry, healthReason: context.buildHealthReason(faults, language) };
      const maintenance = listedMaintenance(
        activeMaintenances.filter((active) => active.resourceId === entry.id),
        clock,
      );
      return maintenance ? { ...resource, maintenance } : resource;
    });
  };
  // Share the expensive list queries, but never share one user's access with
  // another socket. Reuse the existing authorization cache/retraining rules.
  // Keyed by the user and what their reader can do: only a reader that offers a function gets the fields for it.
  const payloadsByUser = new Map<
    string,
    Promise<typeof resourceListPayload & { authenticatedUsername: string; authenticatedDisplayName: string }>
  >();
  // Asked once per list, and only when somebody is signed in. A changed license reaches readers with their next list.
  let maintenanceLicense: Promise<boolean> | undefined;
  let billing: ReturnType<typeof loadBilling> | undefined;
  const forUser = async (userId: number, offers: ReaderOffers) => {
    const showsOverview = offers.sessionOverview;
    const user = await context.usersService.findOne({ id: userId });
    if (!user) return { ...resourceListPayload, authenticatedUsername: '', authenticatedDisplayName: '' };
    const permissions = await context.rbacService.getEffectivePermissions(userId);
    const maintenanceManagedResourceIds = await context.resourceMaintenanceService.getMaintenanceManagedResourceIds(
      user,
      resourceIds,
      permissions,
    );
    const maintenanceLicensed = await (maintenanceLicense ??= isMaintenanceLicensed(context.licenseService));
    const billed = offers.billing ? await (billing ??= loadBilling(context, resources)) : null;
    const viewer = { id: userId, effectivePermissions: permissions };
    // Like the web: only who may see the machine may report a problem with it, manage its maintenance, read about it,
    // ask for it or read its price.
    const visibleIds =
      maintenanceLicensed || offers.maintenance || offers.documentation || offers.introductions || billed
        ? new Set(await context.listVisibility.filterVisible(viewer, resourceIds))
        : new Set<number>();
    const managedVisibleIds =
      maintenanceLicensed && offers.maintenance
        ? resourceIds.filter((id) => maintenanceManagedResourceIds.has(id) && visibleIds.has(id))
        : [];
    const openReports = managedVisibleIds.length
      ? await context.maintenanceRequestService.getOpenRequests(managedVisibleIds)
      : new Map();
    const knownGroups: KnownGroups = new Map();
    const personalized = await Promise.all(
      resources.map(async (resource, index) => {
        const hasIntroduction = await context.resourceUsageService.canControllResource(resource.id, user);
        const base = resourceListPayload.resources[index];
        const activeSessions = activeSessionMap.get(resource.id) ?? [];
        const own = activeSessions.find((session) => session.userId === userId);
        const ownUsageSession = own ? toReaderSession(own, offsetMinutes) : null;
        const canManageResource = permissions.has('resources.update');
        const canManageMaintenance = maintenanceManagedResourceIds.has(resource.id);
        const { maintains, canEndOtherSessions, mayManage } = await otherSessionsAccess(
          context,
          resource,
          activeSessions,
          {
            userId,
            canManageResource,
            showsOverview,
          },
        );
        // The web's "Report a problem" rule: licensed, the machine visible, and not somebody who manages the
        // maintenance anyway.
        const visible = visibleIds.has(resource.id);
        const canRequestMaintenance = maintenanceLicensed && visible && !canManageMaintenance;
        const prices = visible ? billed?.prices.get(resource.id) : undefined;
        return {
          ...base,
          ...(prices ? { price: readerListPrice(prices, billed.currency, user.billingFactor) } : {}),
          ...(offers.projectSwitch && own && resource.type === ResourceType.Machine
            ? await projectSwitchOffer(context, userId, own)
            : {}),
          ...(offers.documentation && visible && hasReaderDocumentation(resource) ? { hasDocumentation: true } : {}),
          ...(offers.introductions
            ? await introductionOffer(context, readerId, viewer, resource.id, {
                visible,
                hasIntroduction,
                knownGroups,
              })
            : {}),
          // At limit 1 this is today's single session; with several sessions the caller's own comes first.
          activeUsageSession: ownUsageSession ?? base.activeUsageSession,
          ownUsageSession,
          activeUsageSessions:
            own || mayManage
              ? listedReaderSessions(activeSessions, offsetMinutes, own, mayManage)
              : base.activeUsageSessions,
          canStart: base.canStart && !own,
          hasIntroduction,
          canManageMaintenance,
          canRequestMaintenance,
          ...(offers.maintenance && canManageMaintenance && visible
            ? {
                maintenanceManagement: listedManagement(maintenanceLicensed, openReports.get(resource.id), new Date()),
              }
            : {}),
          // Ask "Is the machine OK?" before the card holder ends their own session.
          askMaintenanceCheckOnEnd: canRequestMaintenance && resources[index].askMaintenanceCheckOnSessionEnd,
          isIntroducer: (introducersByResourceId.get(resource.id) ?? []).some((role) => role.userId === userId),
          canManageResource,
          canEndOtherSessions,
          ...(showsOverview ? { canManageSessions: maintains } : {}),
          requiresSupervisor:
            resource.supervisionMode === SupervisionMode.SUPERVISION_REQUIRED ||
            (resource.supervisionMode === SupervisionMode.SUPERVISION_ALLOWED && !hasIntroduction),
        };
      }),
    );
    return {
      ...resourceListPayload,
      authenticatedUsername: user.username,
      authenticatedDisplayName: formatUserDisplayName(user),
      // Tells the reader that it may ask for balance, prices, cost and top-ups.
      ...(billed ? { billing: { currency: billed.currency.currency } } : {}),
      ...(showsOverview
        ? { sessionsElsewhere: await elsewhere.payloadFor(user, permissions, maintenanceLicensed) }
        : {}),
      resources: offers.maintenance
        ? withMaintenance(personalized, await context.readerLanguage(user.locale))
        : personalized,
    };
  };
  const signedOutPayload = async (showsMaintenance: boolean) =>
    showsMaintenance
      ? {
          ...resourceListPayload,
          resources: withMaintenance(resourceListPayload.resources, await context.readerLanguage()),
        }
      : resourceListPayload;
  await Promise.all(
    sockets.map(async (socket) => {
      const userId = socket.state.verifiedUserId;
      const offers = readerOffers(socket);
      const key = `${userId}:${JSON.stringify(offers)}`;
      if (userId != null && !payloadsByUser.has(key)) payloadsByUser.set(key, forUser(userId, offers));
      const payload = userId == null ? await signedOutPayload(offers.maintenance) : await payloadsByUser.get(key);
      const sessionsElsewhereOn =
        userId != null && offers.sessionOverview ? await elsewhere.machinesOf(userId) : undefined;
      // A different card may have been presented while the queries were pending. Nothing may wait after this check.
      if (socket.state.verifiedUserId !== userId) return;
      if (sessionsElsewhereOn) socket.state.sessionsElsewhereOn = sessionsElsewhereOn;
      const resourceListResponse = new AttractapEvent(AttractapEventType.RESOURCE_LIST, withinFrameLimit(payload));
      // Counts only: the payload names the logged-in user and every resource.
      const { revision, resources } = payload;
      context.logger.debug(
        `Sending resource list to socket ${socket.id} (revision ${revision}, ${resources.length} resources)`,
      );
      await socket.sendMessage(resourceListResponse);
    }),
  );
}
