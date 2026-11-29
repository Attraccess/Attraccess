import { formatUserDisplayName, getSupportedDeviceLanguage } from '@attraccess/shared';
import { SupervisionMode } from '@attraccess/application-models';

import { SettingsService } from '../../../../settings/settings.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { rethrowValkeyUnavailable } from '../../../../cluster/valkey-call';
import { ReaderRouter, armFailure } from '../../reader-router';
import { ReaderScreenService, screenOwner } from '../../reader-screen.service';
import { WebSocket } from 'ws';

import { MetricsService } from '../../../../metrics/metrics.service';

import { ResourceIntroducersService } from '../../../../resources/introducers/resourceIntroducers.service';

import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';

import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';

import { UsersService } from '../../../../users-and-auth/users/users.service';

import { AttractapService } from '../../../attractap.service';
import { asCoreUser } from '../../../core-user';
import { ATTRACTAP_RESOURCE_READS, type AttractapResourceReads } from '../../../reader-resource-reads.port';

import { ReleaseDecisionService } from '../../../../resources/release-decisions/release-decision.service';
import { CardConversationService } from '../../card-conversation.service';
import { CardOperationsService } from '../../card-operations.service';
import { CardWriterPolicyService } from '../../card-writer-policy.service';
import { WebsocketService } from '../../websocket.service';

import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket, CardDetection } from '../../websocket.types';

import { ResourceListService } from '../resource-list/resource-list.service';
import { AttractapSupervisionHandler } from '../supervision/supervision.handler';
import { AttractapFormsHandler } from '../forms/forms.handler';
import { CardSessionService } from '../ui/card-session.service';
import { CARD_WRITE_START_ERRORS, assertReaderRelaysCards } from './card-write-errors';
import type { EnrollPayload, ResetPayload } from './card-arm-payloads';
import { assertReaderPaired } from '../../../reader-pairing';
import type { AuditAuthenticationMethod as AuthenticationMethod } from '@attraccess/application-models';

export { CARD_WRITE_START_ERRORS } from './card-write-errors';

/**
 * How long an armed enrollment or reset waits for its card. The reader gives up after 30 s
 * (firmware ENROLLMENT_TIMEOUT_MS / RESET_TIMEOUT_MS); the margin covers delivery and clock drift.
 */
export const ARMED_CARD_OPERATION_TTL_MS = 30_000 + 30_000;

const armedTooLongAgo = (armedAt: number | undefined) =>
  armedAt == null || Date.now() - armedAt > ARMED_CARD_OPERATION_TTL_MS;

@Injectable()
export class AttractapCardHandler implements OnModuleInit {
  protected readonly logger = new Logger(AttractapCardHandler.name);

  @Inject(SettingsService)
  protected settingsService: SettingsService;

  @Inject(WebsocketService)
  protected websocketService: WebsocketService;

  @Inject(AttractapService)
  protected attractapService: AttractapService;

  @Inject(UsersService)
  protected usersService: UsersService;

  @Inject(ResourceUsageService)
  protected resourceUsageService: ResourceUsageService;

  @Inject(ResourceIntroducersService)
  protected resourceIntroducersService: ResourceIntroducersService;

  @Inject(MetricsService)
  protected metricsService: MetricsService;

  @Inject(RbacService)
  protected rbacService: RbacService;

  @Inject(ATTRACTAP_RESOURCE_READS)
  protected resourceReads: AttractapResourceReads;

  @Inject(CardOperationsService)
  protected cardOperations: CardOperationsService;

  @Inject(CardWriterPolicyService)
  protected cardWriterPolicy: CardWriterPolicyService;

  @Inject(CardConversationService)
  protected cardConversations: CardConversationService;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  @Inject(ResourceListService)
  protected resourceListService: ResourceListService;

  @Inject(AttractapSupervisionHandler)
  protected supervisionHandler: AttractapSupervisionHandler;

  @Inject(AttractapFormsHandler)
  protected formsHandler: AttractapFormsHandler;

  @Optional()
  @Inject(ReaderRouter)
  protected readerRouter?: ReaderRouter;

  @Optional()
  @Inject(ReaderScreenService)
  protected readerScreen?: ReaderScreenService;

  @Optional()
  @Inject(ReleaseDecisionService)
  protected releaseDecisions?: ReleaseDecisionService;

  /** Without Nest (unit tests) this instance is the whole cluster. */
  protected get router(): ReaderRouter {
    return (this.readerRouter ??= new ReaderRouter(this.websocketService));
  }

  protected get screen(): ReaderScreenService {
    return (this.readerScreen ??= new ReaderScreenService());
  }

  /** Other instances arm the readers this instance holds through these (ATT-1163). */
  public onModuleInit(): void {
    this.router.handle(ENROLL, (payload: EnrollPayload) => this.armEnrollmentLocally(payload));
    this.router.handle(RESET, (payload: ResetPayload) => this.armResetLocally(payload));
  }

  /** An armed enrollment or reset ended on this socket (also on disconnect): its reader screen claim goes. */
  public endCardFlows(socket: AuthenticatedWebSocket, readerId: number | null = socket.readerId): void {
    this.releaseClaim(readerId, socket.state.enrollment?.screenClaim);
    this.releaseClaim(readerId, socket.state.resetNfcCardData?.screenClaim);
    socket.state.enrollment = null;
    socket.state.resetNfcCardData = null;
  }

  private releaseClaim(readerId: number | null, claim: string | undefined): void {
    if (claim && readerId != null) this.screen.release(readerId, claim);
  }

  /**
   * A card was tapped for a login. The user becomes the connection's verified user only after the
   * server authenticated the card with the stored key; a UID alone gets nothing.
   * `previousUserId` is who was logged in before this tap (the router already logged them out).
   */
  public async handleCardTap(
    socket: AuthenticatedWebSocket,
    detection: CardDetection,
    resourceId: number,
    previousUserId: number | null = null,
  ) {
    this.metricsService.attractapNfcTapsTotal.inc({ reader_id: String(socket.readerId) });
    const reply = (payload: Record<string, unknown>) =>
      socket.sendMessage(new AttractapEvent(AttractapEventType.CARD_AUTHENTICATION_DATA, payload));

    const verified = await this.cardOperations.verifyCard(socket, 'tap', detection);
    if (!verified.ok) {
      this.forgetLoginState(socket, null, previousUserId);
      if (verified.error === 'CARD_NOT_FOUND') await this.countUnknownCard(socket, resourceId);
      await reply({ error: verified.error });
      return;
    }
    const nfcCard = verified.card;
    const language = await this.settingsService.resolveLanguage(nfcCard.user.locale);

    // No await from here to the card session: a logout, re-authentication or disconnect handled in
    // between would find a verified user without a card session to end.
    this.forgetLoginState(socket, nfcCard.user.id, previousUserId);
    socket.state.verifiedUserId = nfcCard.user.id;
    socket.state.verifiedCardUid = detection.uid;
    // Steps and user-scoped slots are bound to this card session (ATT-1187); the reader carries the id.
    const cardSession = this.cardSessions.issue(socket, nfcCard.user.id, language === 'de' ? 'de' : 'en');

    const hasIntroduction = await this.resourceUsageService.canControllResource(resourceId, asCoreUser(nfcCard.user));
    const isIntroducer = await this.resourceIntroducersService.isIntroducer(resourceId, nfcCard.user.id, true);

    const resource = await this.resourceReads.findResource(resourceId);
    const supervisionMode = resource?.supervisionMode ?? SupervisionMode.INTRODUCTION_REQUIRED;

    // Whether this tap must be authorised by a supervisor before a session can start (ATT-493):
    // - SUPERVISION_REQUIRED: always, even for introduced users (mirrors the solo-start guard).
    // - SUPERVISION_ALLOWED: only when the user is not (yet) introduced.
    // INTRODUCTION_REQUIRED never allows a supervised start, so the reader falls back to its
    // existing "no introduction" handling.
    const requiresSupervisor =
      supervisionMode === SupervisionMode.SUPERVISION_REQUIRED ||
      (supervisionMode === SupervisionMode.SUPERVISION_ALLOWED && !hasIntroduction);
    const canManageResource = (await this.rbacService.getEffectivePermissions(nfcCard.user.id)).has('resources.update');

    // The login may have ended (logout, re-authentication, new tap) or the connection closed during
    // the lookups above: then this tap logs nobody in.
    if (
      socket.readyState !== WebSocket.OPEN ||
      socket.state.verifiedUserId !== nfcCard.user.id ||
      !this.cardSessions.isLive(socket, cardSession.id)
    ) {
      this.cardSessions.end(socket, cardSession.id, socket.readyState === WebSocket.OPEN ? 'reader' : 'disconnect');
      return;
    }

    await reply({
      username: nfcCard.user.username,
      displayName: formatUserDisplayName(nfcCard.user),
      language,
      cardSessionId: cardSession.id,
      languageFallback: !getSupportedDeviceLanguage(nfcCard.user.locale),
      canManageResource,
      hasIntroduction,
      isIntroducer,
      supervisionMode,
      requiresSupervisor,
    });
    // Supplemental list queries must neither delay nor prevent physical card
    // verification. The reader keeps actions disabled until access arrives.
    void this.resourceListService.sendResourceListToSocket(socket).catch((error) => {
      this.logger.error(`Failed to refresh resources after card authentication for reader ${socket.readerId}`, error);
    });
  }

  /** A card nobody knows, tapped at a reader of the resource, is a refused release. Counting never fails the tap. */
  private async countUnknownCard(socket: AuthenticatedWebSocket, resourceId: number): Promise<void> {
    if (!this.releaseDecisions || socket.readerId == null) return;
    const reader = await this.attractapService.findReaderById(socket.readerId).catch((error: Error) => {
      this.logger.warn(`Could not count an unknown card at reader ${socket.readerId}: ${error.message}`);
      return null;
    });
    // The reader sends the resource id: only one of its own resources is counted.
    if (!reader?.resources?.some((resource) => resource.id === resourceId)) return;
    await this.releaseDecisions.denied({ resourceId, userId: null, origin: 'reader' }, 'unknown_card');
  }

  /**
   * A tap by someone else ends what the previous login left on the connection: form answers and a
   * supervision the reader started for them. The same user tapping again (a card confirmation)
   * keeps both. A web-started supervision belongs to the reader, not to a login, and stays.
   */
  private forgetLoginState(socket: AuthenticatedWebSocket, userId: number | null, previousUserId: number | null) {
    if (userId === null || userId !== previousUserId) {
      this.formsHandler.endReaderForms(socket);
    }
    const flow = socket.state.supervisionFlow;
    if (flow && !flow.webInitiated && flow.requesterUserId !== userId) {
      this.supervisionHandler.cancelForSocket(socket);
    }
  }

  /** Forget who is logged in on this connection (logout, timeout, disconnect, new tap). */
  public clearVerifiedUser(socket: AuthenticatedWebSocket) {
    socket.state.verifiedUserId = null;
    socket.state.verifiedCardUid = null;
  }

  public async startResetOfNfcCard(data: {
    readerId: number;
    userId: number;
    cardId: number;
    authenticationMethod?: AuthenticationMethod;
    apiTokenId?: number;
  }) {
    const reader = await this.attractapService.findReaderById(data.readerId);

    if (!reader) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_NOT_FOUND);
    }
    assertReaderPaired(reader);
    await this.assertWriterAllowed(data.readerId);

    const user = await this.usersService.findOne({ id: data.userId });

    if (!user) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.USER_NOT_FOUND);
    }

    const holders = await this.router.holders(data.readerId).catch(rethrowValkeyUnavailable);
    if (holders.length === 0) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_OFFLINE);
    }
    const local = this.router.localSockets(data.readerId);
    if (local.length > 0) assertReaderRelaysCards(local);
    const nfcCard = await this.attractapService.getNFCCardByID(data.cardId);

    if (!nfcCard) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.CARD_NOT_FOUND);
    }
    if (nfcCard.type === 'uid-only') {
      throw new BadRequestException(CARD_WRITE_START_ERRORS.CARD_IS_UID_ONLY);
    }

    const screenClaim = screenOwner('reset', randomUUID());
    if (!(await this.screen.claim(data.readerId, screenClaim, ARMED_CARD_OPERATION_TTL_MS))) {
      throw new ConflictException(CARD_WRITE_START_ERRORS.READER_BUSY);
    }
    const payload: ResetPayload = {
      readerId: data.readerId,
      cardId: nfcCard.id,
      auditPrincipal: {
        userId: user.id,
        authenticationMethod: data.authenticationMethod ?? 'session',
        ...(data.authenticationMethod === 'api-token' ? { apiTokenId: data.apiTokenId } : {}),
      },
      username: nfcCard.user.username,
      displayName: formatUserDisplayName(nfcCard.user),
      // Without other instances the claim is not kept, and the socket state stays as it always was.
      screenClaim: this.router.cluster.enabled ? screenClaim : undefined,
    };
    // The reset is armed on one connection, the reader's newest; the server resets the card that arrives there.
    const [outcome] = await this.router.onHolders([holders[0]], {
      type: RESET,
      payload,
      local: () => this.armResetLocally(payload),
      timeoutMs: ROUTE_TIMEOUT_MS,
    });
    if (!outcome.ok) {
      this.screen.release(data.readerId, screenClaim);
      throw outcome.error;
    }
  }

  /** Arms the reset on this instance's connection of the reader. */
  protected async armResetLocally(payload: ResetPayload): Promise<void> {
    const sockets = this.router.localSockets(payload.readerId);
    if (sockets.length === 0) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_OFFLINE);
    }
    assertReaderRelaysCards(sockets);
    if (sockets.some((socket) => this.isBusyWithCardFlow(socket))) {
      throw new ConflictException(CARD_WRITE_START_ERRORS.READER_BUSY);
    }
    const socket = sockets[0];

    // The reader only learns who the card belongs to. The key stays on the server: the next card
    // presented here is reset by the server, and the record is dropped once the card confirmed it.
    socket.state.resetNfcCardData = {
      cardId: payload.cardId,
      auditPrincipal: payload.auditPrincipal,
      armedAt: Date.now(),
      ...(payload.screenClaim ? { screenClaim: payload.screenClaim } : {}),
    };
    const reset = socket.state.resetNfcCardData;

    try {
      await socket.sendMessage(
        new AttractapEvent(AttractapEventType.RESET_NFC_CARD, {
          username: payload.username,
          displayName: payload.displayName,
        }),
      );
    } catch (error) {
      if (socket.state.resetNfcCardData === reset) socket.state.resetNfcCardData = null;
      this.logger.debug(`Failed to send RESET_NFC_CARD to client ${socket.id}: ${String(error)}`);
      throw error;
    }
  }

  /** A card was presented to a reader that is waiting to reset one. */
  public async handleResetCard(socket: AuthenticatedWebSocket, detection: CardDetection) {
    const reply = (payload: Record<string, unknown>) =>
      socket.sendMessage(new AttractapEvent(AttractapEventType.RESET_NFC_CARD, payload));
    const reset = socket.state.resetNfcCardData;
    if (!reset) {
      await reply({ error: 'RESET_NFC_CARD_DATA_NOT_SET' });
      return;
    }
    const refusal = await this.refuseCardWrite(socket, reset.armedAt, 'RESET_EXPIRED');
    if (refusal) {
      if (socket.state.resetNfcCardData === reset) this.endCardFlows(socket);
      await reply({ error: refusal });
      return;
    }

    const outcome = await this.cardOperations.reset(socket, detection, reset);
    if (socket.state.resetNfcCardData !== reset) return;
    if (!outcome.ok) {
      // The reader stays on its screen and may retry with the same card within the timeout.
      this.logger.warn(`Reset of NFC card failed: ${outcome.error}`);
      await socket.sendMessage(new AttractapEvent(AttractapEventType.RESET_NFC_CARD, { error: outcome.error }));
      return;
    }
    this.endCardFlows(socket);
    await socket.sendMessage(new AttractapEvent(AttractapEventType.RESET_NFC_CARD, { success: true }));
  }

  // Reader actively cancelled (user pressed cancel) or the reset timed out.
  public async onResetNfcCardCancel(socket: AuthenticatedWebSocket) {
    this.logger.log('Reset of NFC card cancelled by reader');
    this.releaseClaim(socket.readerId, socket.state.resetNfcCardData?.screenClaim);
    socket.state.resetNfcCardData = null;
    this.cardConversations.abort(socket, 'CARD_REMOVED', 'reset');
  }

  public async startEnrollOfNewNfcCard(data: {
    readerId: number;
    userId: number;
    actorId?: number;
    authenticationMethod?: AuthenticationMethod;
    apiTokenId?: number;
  }) {
    const reader = await this.attractapService.findReaderById(data.readerId);

    if (!reader) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_NOT_FOUND);
    }

    assertReaderPaired(reader);
    if (!reader.firmware.capabilities.cardEnrollment) {
      throw new BadRequestException(CARD_WRITE_START_ERRORS.READER_CARD_ENROLLMENT_NOT_SUPPORTED);
    }
    await this.assertWriterAllowed(data.readerId);

    const user = await this.usersService.findOne({ id: data.userId });

    if (!user) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.USER_NOT_FOUND);
    }

    const holders = await this.router.holders(data.readerId).catch(rethrowValkeyUnavailable);
    if (holders.length === 0) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_OFFLINE);
    }
    const local = this.router.localSockets(data.readerId);
    if (local.length > 0) assertReaderRelaysCards(local);

    const screenClaim = screenOwner('enrollment', randomUUID());
    if (!(await this.screen.claim(data.readerId, screenClaim, ARMED_CARD_OPERATION_TTL_MS))) {
      throw new ConflictException(CARD_WRITE_START_ERRORS.READER_BUSY);
    }
    const authenticationMethod = data.authenticationMethod ?? 'session';
    const payload: EnrollPayload = {
      readerId: data.readerId,
      userId: user.id,
      auditPrincipal: {
        userId: data.actorId ?? user.id,
        authenticationMethod,
        ...(authenticationMethod === 'api-token' ? { apiTokenId: data.apiTokenId } : {}),
      },
      username: user.username,
      displayName: formatUserDisplayName(user),
      screenClaim: this.router.cluster.enabled ? screenClaim : undefined,
    };
    const outcomes = await this.router.onHolders(holders, {
      type: ENROLL,
      payload,
      local: () => this.armEnrollmentLocally(payload),
      timeoutMs: ROUTE_TIMEOUT_MS,
    });
    // As before, a reader that took no event still answers the caller with success; it only frees the claim.
    if (!outcomes.some((outcome) => outcome.ok && outcome.value)) this.screen.release(data.readerId, screenClaim);
    if (!outcomes.some((outcome) => outcome.ok)) {
      throw armFailure(outcomes, new NotFoundException(CARD_WRITE_START_ERRORS.READER_OFFLINE));
    }
  }

  /** Arms the enrollment on this instance's sockets of the reader; true when one of them took it. */
  protected async armEnrollmentLocally(payload: EnrollPayload): Promise<boolean> {
    const sockets = this.router.localSockets(payload.readerId);
    if (sockets.length === 0) {
      throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_OFFLINE);
    }
    assertReaderRelaysCards(sockets);
    if (sockets.some((socket) => this.isBusyWithCardFlow(socket))) {
      throw new ConflictException(CARD_WRITE_START_ERRORS.READER_BUSY);
    }

    // Send to all active sockets for this reader to avoid targeting a stale/disconnecting socket
    const tasks = sockets.map(async (socket) => {
      socket.state.enrollment = {
        userId: payload.userId,
        auditPrincipal: payload.auditPrincipal,
        armedAt: Date.now(),
        ...(payload.screenClaim ? { screenClaim: payload.screenClaim } : {}),
      };
      const enrollment = socket.state.enrollment;
      try {
        const delivered = await socket.sendMessage(
          new AttractapEvent(AttractapEventType.ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO, {
            username: payload.username,
            displayName: payload.displayName,
          }),
        );
        if (!delivered && socket.state.enrollment === enrollment) socket.state.enrollment = null;
        return Boolean(delivered);
      } catch (error) {
        if (socket.state.enrollment === enrollment) socket.state.enrollment = null;
        // Log and continue; other sockets may still deliver the event
        this.logger.debug(
          `Failed to send ENROLL_NEW_CARD_GET_AVAILABLE_KEY_NO to client ${socket.id}: ${String(error)}`,
        );
        return false;
      }
    });

    const results = await Promise.allSettled(tasks);
    return results.some((result) => result.status === 'fulfilled' && result.value);
  }

  /** A card was presented to a reader that is waiting to enroll one. The server writes and proves the key. */
  public async handleEnrollCard(socket: AuthenticatedWebSocket, detection: CardDetection) {
    const reply = (payload: Record<string, unknown>) =>
      socket.sendMessage(new AttractapEvent(AttractapEventType.ENROLL_NEW_CARD, payload));
    const enrollment = socket.state.enrollment;
    if (!enrollment) {
      await reply({ error: 'USER_NOT_SET' });
      return;
    }
    const refusal = await this.refuseCardWrite(socket, enrollment.armedAt, 'ENROLLMENT_EXPIRED');
    if (refusal) {
      if (socket.state.enrollment === enrollment) {
        this.releaseClaim(socket.readerId, enrollment.screenClaim);
        socket.state.enrollment = null;
      }
      await reply({ error: refusal });
      return;
    }

    const outcome = await this.cardOperations.enroll(socket, detection, enrollment);
    if (socket.state.enrollment !== enrollment) return;
    if (!outcome.ok) {
      // The enrollment stays armed: the reader may present the card again within the same session.
      this.logger.warn(`Enroll new card failed: ${outcome.error}`);
      await socket.sendMessage(new AttractapEvent(AttractapEventType.ENROLL_NEW_CARD, { error: outcome.error }));
      return;
    }
    this.releaseClaim(socket.readerId, enrollment.screenClaim);
    socket.state.enrollment = null;
    await socket.sendMessage(new AttractapEvent(AttractapEventType.ENROLL_NEW_CARD, { success: true }));
  }

  // Reader actively cancelled (user pressed cancel) or the enrollment timed out.
  public async onEnrollNewCardCancel(socket: AuthenticatedWebSocket) {
    this.logger.log('Enroll new card cancelled by reader');
    this.releaseClaim(socket.readerId, socket.state.enrollment?.screenClaim);
    socket.state.enrollment = null;
    this.cardConversations.abort(socket, 'CARD_REMOVED', 'enroll');
  }

  /**
   * One screen flow per reader; any supervision counts, so busy is the same with or without Valkey's claim. An
   * enrollment or reset past its time ends here: its result or the reader's cancel may never arrive (ATT-1426).
   * Not while a card conversation runs (it has its own deadline): a write in progress still reports its result.
   */
  private isBusyWithCardFlow(socket: AuthenticatedWebSocket): boolean {
    const armed = socket.state.enrollment ?? socket.state.resetNfcCardData;
    if (armed && armedTooLongAgo(armed.armedAt) && !socket.state.cardConversation) this.endCardFlows(socket);
    const { enrollment, resetNfcCardData, massIntroductionFlow, supervisionFlow } = socket.state;
    return !!(enrollment || resetNfcCardData || massIntroductionFlow || supervisionFlow);
  }

  /** The admin policy as an error code the frontend translates; other failures pass through. */
  private async assertWriterAllowed(readerId: number) {
    try {
      await this.cardWriterPolicy.assertAllowed(readerId);
    } catch (error) {
      if (error instanceof ForbiddenException) {
        throw new ForbiddenException(CARD_WRITE_START_ERRORS.READER_NOT_ALLOWED_TO_WRITE_CARDS);
      }
      throw error;
    }
  }

  /**
   * Checked again when the card arrives: the arming may be stale, or the admin may have taken the
   * reader off the allow-list since. Resolves with the error code for the reader, or null.
   */
  private async refuseCardWrite(
    socket: AuthenticatedWebSocket,
    armedAt: number | undefined,
    expiredError: string,
  ): Promise<string | null> {
    if (armedTooLongAgo(armedAt)) return expiredError;
    if (socket.readerId == null) return CARD_WRITE_START_ERRORS.READER_NOT_ALLOWED_TO_WRITE_CARDS;
    try {
      await this.cardWriterPolicy.assertAllowed(socket.readerId);
      return null;
    } catch (error) {
      if (!(error instanceof ForbiddenException)) {
        this.logger.error(`Card writer policy check failed for reader ${socket.readerId}`, error);
      }
      return CARD_WRITE_START_ERRORS.READER_NOT_ALLOWED_TO_WRITE_CARDS;
    }
  }
}

const ENROLL = 'card.enroll';
const RESET = 'card.reset';
/** Arming waits for the reader's ACK (with retries) on the holding instance. */
const ROUTE_TIMEOUT_MS = 20_000;
