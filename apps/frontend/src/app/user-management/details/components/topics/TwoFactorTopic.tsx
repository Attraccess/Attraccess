import { useState } from 'react';
import { useGetUserTwoFactorRecovery } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ShieldCheckIcon } from 'lucide-react';
import { useLastQueryError } from '../../../../../api/useLastQueryError';
import { useAuth } from '../../../../../hooks/useAuth';
import { TwoFactorRecoverySection } from '../twoFactorRecovery';
import { UserSheet } from '../UserSheet';
import { TopicEntry, type TopicVariant } from './TopicEntry';
import en from '../../en.json';
import de from '../../de.json';

/** The state of the user's two-factor sign-in; a waiting recovery request is highlighted. */
export function TwoFactorTopic({ userId, variant }: Readonly<{ userId: number; variant: TopicVariant }>) {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const allowed = hasPermission('users.two-factor.reset');
  const {
    data: overview,
    error,
    refetch,
  } = useGetUserTwoFactorRecovery({ path: { userId } }, undefined, {
    enabled: allowed,
  });
  // Kept through a retry, so that its button stays.
  const isError = !!useLastQueryError(error, overview !== undefined, userId);
  const [isOpen, setIsOpen] = useState(false);
  if (!allowed) return null;

  const hasRequest = !!overview?.pendingRequest;
  let value: string;
  if (!overview) value = isError ? t(variant === 'tile' ? 'topicLoadErrorTile' : 'topicLoadError') : '…';
  else if (hasRequest) value = t(variant === 'tile' ? 'twoFactor.requestShort' : 'twoFactor.request');
  else if (overview.recoveryPending)
    value = t(variant === 'tile' ? 'twoFactor.recoveryPendingShort' : 'twoFactor.recoveryPending');
  else if (overview.ssoUser) value = t(variant === 'tile' ? 'twoFactor.ssoShort' : 'twoFactor.sso');
  else value = t(overview.totpEnabled ? 'twoFactor.setUp' : 'twoFactor.notSetUp');
  // Without two-factor sign-in there is nothing to recover. The sign-in of SSO users is the provider's business; only
  // what is left from before is still handled here.
  const hasRecovery = hasRequest || !!overview?.recoveryPending;
  const hasTask = !!overview && (hasRecovery || (!overview.ssoUser && overview.totpEnabled));

  let action;
  if (hasTask) action = { label: t('open'), onPress: () => setIsOpen(true) };
  // A waiting request must not stay out of reach.
  else if (!overview && isError)
    action = { label: t('loadError.retry'), onPress: () => void refetch(), isDirect: true };

  return (
    <>
      <TopicEntry
        variant={variant}
        icon={<ShieldCheckIcon />}
        label={t(variant === 'tile' ? 'twoFactor.tileTitle' : 'twoFactor.title')}
        value={value}
        isAttention={hasRequest}
        action={action}
        data-cy="user-topic-two-factor"
      />
      <UserSheet isOpen={isOpen} onClose={() => setIsOpen(false)} title={t('twoFactor.title')}>
        <TwoFactorRecoverySection userId={userId} />
      </UserSheet>
    </>
  );
}
