import { MessageReferenceType, type MessageRecord, type UsageSessionUser } from '@attraccess/application-models';
import { optionalUserDisplayName } from '@attraccess/shared';
import { Inject, Injectable } from '@nestjs/common';
import { createTranslator } from '../../i18n/translate';
import { ResourceIntroducersService } from '../../resources/introducers/resourceIntroducers.service';
import { ResourceNotFoundException } from '../../exceptions/resource.notFound.exception';
import { ResourceUsageService } from '../../resources/usage/sessions/resource-usage.service';
import { RbacService } from '../../users-and-auth/rbac/rbac.service';
import { CONVERSATION_STORE, type ConversationStore } from '../conversation-store.port';
import { MessagingService } from '../messaging.service';
import { MessageRateLimitService } from '../rate-limiting/message-rate-limit.service';
import * as de from './machine-help.de.json';
import * as en from './machine-help.en.json';
import { NoMachineManagerError } from './no-machine-manager.error';

const t = createTranslator({ en, de });

/** Tells everyone who manages a machine that somebody cannot end a session on it (ATT-1760). */
@Injectable()
export class MachineHelpService {
  constructor(
    @Inject(CONVERSATION_STORE) private readonly store: ConversationStore,
    private readonly messaging: MessagingService,
    private readonly rateLimit: MessageRateLimitService,
    private readonly usage: ResourceUsageService,
    private readonly introducers: ResourceIntroducersService,
    private readonly rbac: RbacService,
  ) {}

  /**
   * Sends the ready-made message for a running session the sender may end: to the only manager in their 1:1
   * conversation, or to all of them in one group conversation per machine and sender.
   */
  async askToEndSession(resourceId: number, sender: UsageSessionUser, usageId?: number): Promise<MessageRecord> {
    const session = await this.usage.findSessionToEnd(resourceId, sender, usageId);
    const resourceName = await this.store.findResourceName(resourceId);
    if (resourceName === null) throw new ResourceNotFoundException(resourceId);
    const managerIds = await this.managersOf(resourceId, sender.id);
    if (managerIds.length === 0) throw new NoMachineManagerError();

    const conversation =
      managerIds.length === 1
        ? await this.messaging.getOrCreateConversation(sender.id, managerIds[0])
        : await this.openGroup(resourceId, sender.id, managerIds);
    const text = t(sender.locale, session.userId === sender.id ? 'ownSession' : 'otherSession', {
      userName: optionalUserDisplayName(sender) ?? '',
      sessionUserName: optionalUserDisplayName(session.user) ?? '',
      resourceName,
    });
    return this.messaging.sendMessage(conversation.id, sender.id, text, {
      referenceType: MessageReferenceType.RESOURCE,
      referenceId: resourceId,
    });
  }

  private async openGroup(resourceId: number, senderId: number, managerIds: number[]) {
    await this.rateLimit.assertWithinLimit('contact', senderId);
    return this.store.getOrCreateMachineHelpConversation(resourceId, senderId, managerIds);
  }

  /** Who may force the end of a session on the machine, and can sign in; without the sender. */
  private async managersOf(resourceId: number, senderId: number): Promise<number[]> {
    const [holders, grants] = await Promise.all([
      this.rbac.getActiveUserIdsWithPermission('resources.update'),
      this.introducers.getMany(resourceId),
    ]);
    const granted = await this.store.activeUserIds(grants.map((grant) => grant.userId));
    return [...new Set([...holders, ...granted])].filter((id) => id !== senderId);
  }
}
