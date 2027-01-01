import { useState } from 'react';
import { useGetUserTwoFactorRecovery } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ShieldCheckIcon } from 'lucide-react';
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
  const { data: overview, isError } = useGetUserTwoFactorRecovery({ path: { userId } }, undefined, {
    enabled: allowed,
  });
  const [isOpen, setIsOpen] = useState(false);
  if (!allowed) return null;

  const hasRequest = !!overview?.pendingRequest;
  let value: string;
  if (!overview) value = isError ? t('topicLoadError') : '…';
  else if (hasRequest) value = t('twoFactor.request');
  else if (overview.recoveryPending) value = t('twoFactor.recoveryPending');
  else if (overview.ssoUser) value = t(variant === 'tile' ? 'twoFactor.ssoShort' : 'twoFactor.sso');
  else value = t(overview.totpEnabled ? 'twoFactor.setUp' : 'twoFactor.notSetUp');
  // The sign-in of SSO users is the provider's business; only a request left from before is still decided here.
  const hasTask = !!overview && (!overview.ssoUser || hasRequest);

  return (
    <>
      <TopicEntry
        variant={variant}
        icon={<ShieldCheckIcon />}
        label={t(variant === 'tile' ? 'twoFactor.tileTitle' : 'twoFactor.title')}
        value={value}
        isAttention={hasRequest}
        action={hasTask ? { label: t('open'), onPress: () => setIsOpen(true) } : undefined}
        data-cy="user-topic-two-factor"
      />
      <UserSheet isOpen={isOpen} onClose={() => setIsOpen(false)} title={t('twoFactor.title')}>
        <TwoFactorRecoverySection userId={userId} />
      </UserSheet>
    </>
  );
}
