import { ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { MassIntroductionService } from '../../../../resources/mass-introductions/mass-introduction.service';
import { SettingsService } from '../../../../settings/settings.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import { ReaderIntroductionsService } from './reader-introductions.service';

/**
 * Starts a mass introduction at the reader itself. The scan screen arrives as MASS_INTRODUCTION_START like one
 * started on the web, with what the reader needs to admit people by phone; this event only answers whether it did.
 */
@Injectable()
export class AttractapMassIntroductionStartHandler {
  private readonly logger = new Logger(AttractapMassIntroductionStartHandler.name);

  @Inject(ResourceActionGuard)
  private resourceActionGuard: ResourceActionGuard;

  @Inject(MassIntroductionService)
  private massIntroductions: MassIntroductionService;

  @Inject(ReaderIntroductionsService)
  private introductions: ReaderIntroductionsService;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  @Inject(RbacService)
  private rbacService: RbacService;

  @Inject(UsersService)
  private usersService: UsersService;

  @Inject(SettingsService)
  private settings: SettingsService;

  public async handleStart(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const userId = socket.state.verifiedUserId;
    const { readerId } = socket;
    const { resourceId, groupId, requestId, cardSessionId } = (data.payload ?? {}) as {
      resourceId: number;
      groupId?: unknown;
      requestId?: number;
      cardSessionId?: unknown;
    };
    const type = AttractapEventType.START_MASS_INTRODUCTION;
    this.cardSessions.resume(socket, cardSessionId, userId);
    if (!(await this.resourceActionGuard.validateResourceAction(socket, resourceId, type, requestId))) return;

    const correlation = Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {};
    let result: { success: true } | { error: string };
    try {
      if (groupId !== undefined && !Number.isInteger(groupId)) result = { error: 'INVALID_PARAMS' };
      else if (groupId !== undefined && !(await this.introductions.isGroupOfResource(groupId as number, resourceId))) {
        result = { error: 'NOT_AUTHORIZED' };
      } else {
        const user = await this.usersService.findOne({ id: userId });
        const effectivePermissions = await this.rbacService.getEffectivePermissions(userId);
        await this.massIntroductions.start(
          { ...user, effectivePermissions, authenticationMethod: 'session' } as AuthenticatedUser,
          groupId === undefined ? { resourceId, readerId } : { resourceGroupId: groupId as number, readerId },
          { appUrl: await this.appUrl(), requestId: correlation.requestId },
        );
        result = { success: true };
      }
    } catch (error) {
      if (error instanceof ForbiddenException || error instanceof NotFoundException) {
        result = { error: 'NOT_AUTHORIZED' };
      } else if (error instanceof ConflictException) result = { error: 'READER_BUSY' };
      else {
        this.logger.error(`Failed to start a mass introduction: ${(error as Error).message}`);
        result = { error: 'REQUEST_FAILED' };
      }
    }
    await socket.sendMessage(new AttractapEvent(type, { ...result, resourceId, ...correlation }));
  }

  private async appUrl(): Promise<string | null> {
    return ((await this.settings.getUrl().catch(() => null)) || '').replace(/\/+$/, '') || null;
  }
}
