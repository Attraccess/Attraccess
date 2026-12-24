import { useCallback } from 'react';
import { ConversationListItemDto } from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';

export interface ConversationName {
  /** The partner of a 1:1 conversation, or the subject of a group conversation. */
  title: string;
  /** Who else is in a group conversation, the asker first; undefined for 1:1 conversations. */
  members?: string;
}

/** How the inbox, the thread header and the dashboard widget name a conversation. */
export function useConversationName() {
  const { t } = useTranslations({ en, de });

  return useCallback(
    (conversation?: ConversationListItemDto): ConversationName => {
      const topic = conversation?.introduction ?? conversation?.machineHelp;
      if (!topic) {
        const partner = conversation?.otherParticipant;
        return { title: partner ? formatUserDisplayName(partner) : t('conversations.unknownUser') };
      }

      const kind = conversation.introduction ? 'introduction' : 'machineHelp';
      const members = [...(conversation.participants ?? [])].sort(
        (a, b) => Number(b.id === topic.requesterId) - Number(a.id === topic.requesterId),
      );
      return {
        title: topic.resourceName
          ? t(`conversations.${kind}Title`, { resource: topic.resourceName })
          : t(`conversations.${kind}FallbackTitle`),
        members: members.map(formatUserDisplayName).join(', '),
      };
    },
    [t],
  );
}
