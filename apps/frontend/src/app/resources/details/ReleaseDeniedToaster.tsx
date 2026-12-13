import { useRef } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../components/toastProvider';
import { useLiveUpdates } from '../../../utils/live-updates';
import { createDenialDeduper, releaseDeniedReason } from './releaseDeniedMessage';
import de from './releaseDenied.de.json';
import en from './releaseDenied.en.json';

/**
 * Tells the signed-in person that their own card was refused at this resource's reader (resource page on any tab, or
 * the kiosk page while signed in as them). Render it once per page. The API sends the `release-denied` topic to the
 * card's owner only, so nobody else's denial ever arrives here; this page only picks the events of its own resource.
 * Denials from the web are never forwarded, because the person already sees that error.
 */
export function ReleaseDeniedToaster({
  resourceId,
  resourceName,
}: Readonly<{ resourceId: number; resourceName: string }>) {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const shouldShow = useRef(createDenialDeduper());

  useLiveUpdates({
    topic: 'release-denied',
    onUpdate: (event) => {
      if (event.resourceId !== resourceId) return;
      const reason = releaseDeniedReason(event.reason);
      if (!shouldShow.current(`${resourceId}:${reason}`)) return;
      toast.warning({ title: t('title', { resource: resourceName }), description: t(`reasons.${reason}`) });
    },
  });
  return null;
}
