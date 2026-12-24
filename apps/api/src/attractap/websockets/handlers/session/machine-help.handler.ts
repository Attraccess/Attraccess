import { Inject, Injectable, Logger } from '@nestjs/common';
import { MachineHelpService } from '../../../../messaging/machine-help/machine-help.service';
import { NoMachineManagerError } from '../../../../messaging/machine-help/no-machine-manager.error';
import { MessageRateLimitExceededException } from '../../../../messaging/rate-limiting/message-rate-limit.exception';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../../websocket.types';
import { OncePerReader } from '../once-per-reader';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import { StopRefusalCode, stopRefusal } from './stop-refusal-code';

/** "Contact manager" on a reader after a session could not be ended (capabilities.sessionEndFailure). */
@Injectable()
export class AttractapMachineHelpHandler {
  private readonly logger = new Logger(AttractapMachineHelpHandler.name);
  private readonly sent = new OncePerReader<unknown>();

  @Inject(ResourceActionGuard)
  private resourceActionGuard: ResourceActionGuard;

  @Inject(MachineHelpService)
  private machineHelp: MachineHelpService;

  @Inject(UsersService)
  private usersService: UsersService;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  public async handleContactManager(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    // The reader may end its login while this runs: act for the user who asked.
    const userId = socket.state.verifiedUserId;
    const { resourceId, usageId, requestId, cardSessionId } = (data.payload ?? {}) as {
      resourceId: number;
      usageId?: number;
      requestId?: number;
      cardSessionId?: unknown;
    };
    const type = AttractapEventType.CONTACT_MACHINE_MANAGER;
    this.cardSessions.resume(socket, cardSessionId, userId);
    if (
      !(await this.resourceActionGuard.validateResourceAction(
        socket,
        resourceId,
        type,
        requestId,
        { usageId },
        { resourceId },
      ))
    )
      return;

    const reply = (result: Record<string, unknown>) =>
      socket.sendMessage(
        new AttractapEvent(type, {
          ...result,
          resourceId,
          ...(Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {}),
        }),
      );
    try {
      const user = await this.usersService.findOne({ id: userId });
      await this.sent.run(socket.readerId, JSON.stringify([userId, cardSessionId, resourceId, usageId]), () =>
        this.machineHelp.askToEndSession(resourceId, user, Number.isInteger(usageId) ? usageId : undefined),
      );
    } catch (error) {
      const refusal = this.refusalOf(error);
      this.logger.warn(`Contacting the managers of resource ${resourceId} failed (${refusal})`);
      await reply({ error: refusal });
      return;
    }
    await reply({ success: true });
  }

  private refusalOf(error: unknown): string {
    if (error instanceof NoMachineManagerError) return 'NO_MANAGER';
    if (error instanceof MessageRateLimitExceededException) return 'RATE_LIMITED';
    const { code } = stopRefusal(error);
    if (code === StopRefusalCode.SESSION_NOT_ACTIVE || code === StopRefusalCode.NOT_ALLOWED_TO_END_SESSION) return code;
    // Somebody else's session runs on the shared machine now, not the one the reader means.
    return code === StopRefusalCode.NO_OWN_ACTIVE_SESSION ? StopRefusalCode.SESSION_NOT_ACTIVE : 'CONTACT_FAILED';
  }
}
