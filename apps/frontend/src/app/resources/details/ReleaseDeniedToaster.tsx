import { useRef } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../components/toastProvider';
import { useAuth } from '../../../hooks/useAuth';
import { useLiveUpdates } from '../../../utils/live-updates';
import { createDenialDeduper, isPersonalReason, releaseDeniedReason } from './releaseDeniedMessage';
import de from './releaseDenied.de.json';
import en from './releaseDenied.en.json';

/**
 * Warns the people who have this resource's page open (any tab, or the kiosk page at the machine) when a card is
 * refused at its reader. Render it once per page. The API decides who hears about it and what they may know: the name
 * comes only with full activity access or for one's own denial. Denials from the web are never forwarded, because the
 * person already sees that error.
 */
export function ReleaseDeniedToaster({
  resourceId,
  resourceName,
}: Readonly<{ resourceId: number; resourceName: string }>) {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const toast = useToastMessage();
  const shouldShow = useRef(createDenialDeduper());

  useLiveUpdates({
    topic: 'resource',
    resourceId,
    onUpdate: (event) => {
      if (event.eventType !== 'release_denied') return;
      const reason = releaseDeniedReason(event.reason);
      if (!shouldShow.current(`${resourceId}:${event.userId ?? '-'}:${reason}`)) return;

      const isOwn = !!user && event.userId === user.id;
      const name = event.userName ?? t('anonymousName');
      let description = t(`reasons.${reason}`, { name });
      if (isOwn && isPersonalReason(reason)) description = t(`ownReasons.${reason}`);
      toast.warning({ title: t('title', { resource: resourceName }), description });
    },
  });
  return null;
}
