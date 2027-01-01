import { useState } from 'react';
import { AuthenticationType, useGetOneUserById } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { LockIcon } from 'lucide-react';
import { useAuth } from '../../../../../hooks/useAuth';
import { useIsSsoAccount } from '../../../../../components/userNameForm/useIsSsoAccount';
import { OwnAccountLink } from '../ownAccountLink';
import { SetPasswordForm } from '../setPasswordForm';
import { UserSheet } from '../UserSheet';
import { TopicEntry, type TopicVariant } from './TopicEntry';
import en from '../../en.json';
import de from '../../de.json';

/** Whether a password is set, and setting a new one. Users who sign in with SSO have none to set. */
export function PasswordTopic({ userId, variant }: Readonly<{ userId: number; variant: TopicVariant }>) {
  const { t } = useTranslations({ en, de });
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const [isOpen, setIsOpen] = useState(false);
  const isSso = useIsSsoAccount(user);
  if (!user) return null;

  const isSelf = me?.id === userId;
  const isSet = (user.authenticationDetails ?? []).some((detail) => detail.type === AuthenticationType.LOCAL_PASSWORD);
  const mayChange = !isSso && (isSelf || hasPermission('users.update'));

  let value = t(isSet ? 'password.set' : 'password.notSet');
  if (isSso) value = t('password.sso');
  else if (variant === 'tile' && isSet && mayChange) value = t('password.setNew');

  return (
    <>
      <TopicEntry
        variant={variant}
        icon={<LockIcon />}
        label={t('password.title')}
        value={value}
        action={mayChange ? { label: t('password.reset'), onPress: () => setIsOpen(true) } : undefined}
        data-cy="user-topic-password"
      />
      <UserSheet isOpen={isOpen} onClose={() => setIsOpen(false)} title={t('password.sheetTitle')}>
        {isSelf ? <OwnAccountLink section="password" /> : <SetPasswordForm userId={userId} username={user.username} />}
      </UserSheet>
    </>
  );
}
