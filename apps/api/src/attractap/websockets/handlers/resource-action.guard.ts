import { Inject, Injectable } from '@nestjs/common';
import type { UsageSessionResource } from '@attraccess/application-models';
import { AttractapService } from '../../attractap.service';
import { UsersService } from '../../../users-and-auth/users/users.service';
import { ResourceUsageService } from '../../../resources/usage/sessions/resource-usage.service';
import { AuthenticatedWebSocket, AttractapEvent, AttractapEventType } from '../websocket.types';
import {
  ReaderAction,
  attractapReaderCapabilities,
  readerActionRefusal,
} from '../../../resources/reader-capabilities/reader-capabilities';

/** The reader action behind each Attractap event; events without one (stats, flow buttons) are not actions. */
const READER_ACTION_OF_EVENT: Partial<Record<AttractapEventType, ReaderAction>> = {
  [AttractapEventType.START_RESOURCE_USAGE_SESSION]: 'start',
  [AttractapEventType.STOP_RESOURCE_USAGE_SESSION]: 'stop',
  [AttractapEventType.EXTEND_RESOURCE_USAGE_SESSION]: 'stop',
  // Moving a running session follows who may end it.
  [AttractapEventType.SWITCH_SESSION_PROJECT]: 'stop',
  [AttractapEventType.LOCK_DOOR]: 'lock',
  [AttractapEventType.UNLOCK_DOOR]: 'unlock',
  [AttractapEventType.UNLATCH_DOOR]: 'unlatch',
};

/**
 * What a user disabled after their tap may still do in that card session: end what is running and lock up, so a
 * machine is not left running (and billed) or a door left open. Anything that grants access is refused.
 */
const RELEASING_EVENTS: ReadonlySet<AttractapEventType> = new Set([
  AttractapEventType.STOP_RESOURCE_USAGE_SESSION,
  AttractapEventType.LOCK_DOOR,
]);

/** What the card holder may do about their own session on a machine that is not attached to the reader. */
const OWN_SESSION_EVENTS: ReadonlySet<AttractapEventType> = new Set([
  AttractapEventType.STOP_RESOURCE_USAGE_SESSION,
  AttractapEventType.CONTACT_MACHINE_MANAGER,
]);

/**
 * Allows the action on a machine that is not attached to the reader when the card holder's own session runs there
 * (ATT-1569). Only ending that session, and asking for help when it cannot be ended, accept it: they name it in
 * `usageId`; the pages of its end forms name no session and pass 'any'.
 */
export interface OwnSessionElsewhere {
  usageId: unknown;
}

/** An id a query may take as it is: the reader's JSON can hold anything. */
function isDatabaseId(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) <= 0x7fffffff;
}

@Injectable()
export class ResourceActionGuard {
  @Inject(AttractapService)
  private attractapService: AttractapService;

  @Inject(UsersService)
  private usersService: UsersService;

  @Inject(ResourceUsageService)
  private resourceUsageService: ResourceUsageService;

  public async validateResourceAction(
    socket: AuthenticatedWebSocket,
    resourceId: number,
    eventType: AttractapEventType,
    requestId?: number,
    ownSessionElsewhere?: OwnSessionElsewhere | 'any',
    /** What else the reader recognizes the answer by. */
    echo: Record<string, unknown> = {},
  ): Promise<boolean> {
    const correlation = { ...echo, ...(Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {}) };
    // Read before any await: a READER_SESSION_ENDED arriving meanwhile must not change whom this action checks.
    const verifiedUserId = socket.state.verifiedUserId;
    if (!resourceId) {
      await socket.sendMessage(new AttractapEvent(eventType, { ...correlation, error: 'INVALID_RESOURCE_ID' }));
      return false;
    }

    const reader = await this.attractapService.findReaderById(socket.readerId);
    if (!reader) {
      await socket.sendMessage(new AttractapEvent(eventType, { ...correlation, error: 'READER_NOT_FOUND' }));
      return false;
    }

    const resource =
      reader.resources.find((resource) => resource.id === resourceId) ??
      (await this.machineOfOwnSession(resourceId, eventType, verifiedUserId, ownSessionElsewhere));
    if (!resource) {
      await socket.sendMessage(
        new AttractapEvent(eventType, {
          ...correlation,
          error: 'RESOURCE_NOT_ASSOCIATED_WITH_READER',
        }),
      );
      return false;
    }

    const action = READER_ACTION_OF_EVENT[eventType];
    const refusal = action ? readerActionRefusal(attractapReaderCapabilities(reader), resource, action) : null;
    if (refusal) {
      await socket.sendMessage(new AttractapEvent(eventType, { ...correlation, error: refusal }));
      return false;
    }

    if (verifiedUserId == null) {
      await socket.sendMessage(new AttractapEvent(eventType, { ...correlation, error: 'USER_NOT_AUTHENTICATED' }));
      return false;
    }

    // The card session outlives the tap; a user disabled since then may only release what they hold.
    const user = await this.usersService.findOne({ id: verifiedUserId });
    if (!user || (user.isDisabled && !RELEASING_EVENTS.has(eventType))) {
      await socket.sendMessage(new AttractapEvent(eventType, { ...correlation, error: 'USER_NOT_FOUND' }));
      return false;
    }

    return true;
  }

  /** The unattached machine, if this action is about the card holder's own session on it; otherwise nothing. */
  private async machineOfOwnSession(
    resourceId: number,
    eventType: AttractapEventType,
    userId: number | null,
    elsewhere?: OwnSessionElsewhere | 'any',
  ): Promise<UsageSessionResource | undefined> {
    if (!elsewhere || userId == null || !OWN_SESSION_EVENTS.has(eventType)) return undefined;
    if (!isDatabaseId(resourceId) || (elsewhere !== 'any' && !isDatabaseId(elsewhere.usageId))) return undefined;
    const own = (await this.resourceUsageService.getActiveSessionsForResource(resourceId)).filter(
      (session) => session.userId === userId,
    );
    if (own.length === 0) return undefined;
    if (elsewhere === 'any') return own[0].resource;
    // A project switch continues the session under a new id; the reader may still name the part before it.
    const usageId = await this.resourceUsageService.findLatestPartId(elsewhere.usageId as number);
    return own.find((session) => session.id === usageId)?.resource;
  }
}
