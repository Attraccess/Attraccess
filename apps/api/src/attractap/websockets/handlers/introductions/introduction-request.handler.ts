import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SendMessageDto } from '../../../../messaging/dtos/sendMessage.dto';
import { MessagingService } from '../../../../messaging/messaging.service';
import { MessageRateLimitExceededException } from '../../../../messaging/rate-limiting/message-rate-limit.exception';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import { ReaderIntroductionsService } from './reader-introductions.service';

/** "Ask for an introduction" on a reader: the chat message to the introducers that the web would send. */
@Injectable()
export class AttractapIntroductionRequestHandler {
  private readonly logger = new Logger(AttractapIntroductionRequestHandler.name);

  /** The last message of each reader, for a repeated attempt. */
  private readonly lastSent = new Map<number, { key: string; sentAt: Promise<Date> }>();

  @Inject(ResourceActionGuard)
  private resourceActionGuard: ResourceActionGuard;

  @Inject(MessagingService)
  private messaging: MessagingService;

  @Inject(ReaderIntroductionsService)
  private introductions: ReaderIntroductionsService;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  @Inject(ResourceListVisibilityService)
  private listVisibility: ResourceListVisibilityService;

  @Inject(RbacService)
  private rbacService: RbacService;

  public async handleRequestIntroduction(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    // The reader may end its login while this runs: act for the user who asked.
    const userId = socket.state.verifiedUserId;
    const { resourceId, message, attempt, requestId, cardSessionId } = (data.payload ?? {}) as {
      resourceId: number;
      message?: unknown;
      attempt?: unknown;
      requestId?: number;
      cardSessionId?: unknown;
    };
    const type = AttractapEventType.REQUEST_INTRODUCTION;
    this.cardSessions.resume(socket, cardSessionId, userId);
    if (!(await this.resourceActionGuard.validateResourceAction(socket, resourceId, type, requestId))) return;

    const reply = (result: Record<string, unknown>) =>
      socket.sendMessage(
        new AttractapEvent(type, {
          ...result,
          resourceId,
          ...(Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {}),
        }),
      );

    let sentAt: Date;
    try {
      const effectivePermissions = await this.rbacService.getEffectivePermissions(userId);
      if (
        !effectivePermissions.has('resources.read') ||
        !(await this.listVisibility.canSee({ id: userId, effectivePermissions }, resourceId))
      ) {
        await reply({ error: 'RESOURCE_NOT_FOUND' });
        return;
      }
      const dto = plainToInstance(SendMessageDto, { content: typeof message === 'string' ? message.trim() : message });
      if ((await validate(dto)).length > 0) {
        await reply({ error: 'INVALID_MESSAGE' });
        return;
      }
      const send = async () =>
        (await this.messaging.sendIntroductionRequest(resourceId, userId, dto.content)).createdAt;
      sentAt = await (Number.isSafeInteger(attempt)
        ? this.sendOnce(
            socket.readerId,
            JSON.stringify([userId, cardSessionId, resourceId, attempt, dto.content]),
            send,
          )
        : send());
    } catch (error) {
      if (error instanceof MessageRateLimitExceededException) {
        await reply({ error: 'RATE_LIMITED' });
      } else if (error instanceof NotFoundException) {
        await reply({ error: 'NO_INTRODUCER' });
      } else {
        this.logger.error(`Failed to request an introduction: ${(error as Error).message}`);
        await reply({ error: 'REQUEST_FAILED' });
      }
      return;
    }
    await reply({ success: true, ...this.introductions.requestedAt(socket.readerId, sentAt) });
  }

  /**
   * A reader that got no answer tries the same attempt again, although the message may have been sent. One message per
   * reader is remembered: it shows one person one request at a time.
   */
  private sendOnce(readerId: number, key: string, send: () => Promise<Date>): Promise<Date> {
    const last = this.lastSent.get(readerId);
    if (last?.key === key) return last.sentAt;
    const entry = { key, sentAt: send() };
    this.lastSent.set(readerId, entry);
    // What was not sent is tried anew.
    entry.sentAt.catch(() => {
      if (this.lastSent.get(readerId) === entry) this.lastSent.delete(readerId);
    });
    return entry.sentAt;
  }
}
