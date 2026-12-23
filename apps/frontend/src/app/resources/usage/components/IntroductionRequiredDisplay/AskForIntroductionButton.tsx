import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ResourceIntroducerType,
  useGetOneResourceById,
  useMessagingRequestIntroduction,
} from '@attraccess/react-query-client';
import { MessageCircleIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useAuth } from '../../../../../hooks/useAuth';
import { useResourceIntroducerNames } from '../../../../../hooks/useResourceIntroducerNames';
import en from './translations/en.json';
import de from './translations/de.json';

/** Opens the conversation with every introducer, with a first message ready to send. */
export function AskForIntroductionButton({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToastMessage();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { data: people } = useResourceIntroducerNames(resourceId);
  const introducers = (people ?? []).filter(
    (person) => person.role === ResourceIntroducerType.INTRODUCER && person.userId !== user?.id,
  );

  const ask = useMessagingRequestIntroduction(undefined, {
    // The draft is written here, in the asker's language, rather than taken from the server's English suggestion.
    onSuccess: ({ conversationId }) =>
      navigate(`/messages?conversation=${conversationId}&resourceRef=${resourceId}`, {
        state: { draft: t('draft', { name: resource?.name ?? '' }) },
      }),
    onError: () => toast.error({ title: t('askError'), description: t('askErrorDescription') }),
  });

  if (!introducers.length) return null;

  return (
    <Button
      variant="primary"
      isPending={ask.isPending}
      onPress={() => ask.mutate({ path: { resourceId } })}
      data-cy="ask-for-introduction"
    >
      <MessageCircleIcon className="size-4" />
      {introducers.length === 1 ? t('askOne', { name: introducers[0].displayName }) : t('askAll')}
    </Button>
  );
}
