import { Fragment, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Spinner } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { SsoProvider, useGetOneUserById } from '@attraccess/react-query-client';
import { ChartColumnIcon } from 'lucide-react';
import { useSsoProviders } from '../useSsoProviders';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { useLastQueryError } from '../../../api/useLastQueryError';
import { useAuth } from '../../../hooks/useAuth';
import { useMinWidth } from '../../../hooks/useIsDesktop';
import { isSsoLinkedUser } from '../../../components/userNameForm/isSsoLinkedUser';
import { useIsSsoAccount } from '../../../components/userNameForm/useIsSsoAccount';
import { UserNotFound } from './UserNotFound';
import { UserLoadError } from './UserLoadError';
import { AccountLockoutNotice } from './components/AccountLockoutNotice';
import { DisabledNotice } from './components/DisabledNotice';
import { useKeepFocus } from './components/useKeepFocus';
import { UserHeader } from './components/header/UserHeader';
import { ResourceAccessSection } from './components/introductions/ResourceAccessSection';
import { AccountTopic } from './components/topics/AccountTopic';
import { PasswordTopic } from './components/topics/PasswordTopic';
import { ProfileTopic } from './components/topics/ProfileTopic';
import { RfidCardsTopic } from './components/topics/RfidCardsTopic';
import { RolesTopic } from './components/topics/RolesTopic';
import { SsoTopic } from './components/topics/SsoTopic';
import { TwoFactorTopic } from './components/topics/TwoFactorTopic';
import en from './en.json';
import de from './de.json';

/**
 * One account: what state it is in and what can be done about it, next to what the person may use. From 1024px the
 * account is a side panel; below that it is a set of tiles above the access list.
 */
export function UserDetails({ id, roleIdToAssign }: { id: number; roleIdToAssign?: number }) {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const isSidePanel = useMinWidth(1024);

  const {
    data: user,
    isPending: isPendingUser,
    isFetching: isFetchingUser,
    error: userError,
    refetch: refetchUser,
  } = useGetOneUserById({ path: { id } });
  // Kept through a retry, which clears `error` while it runs.
  const loadError = useLastQueryError(userError, user !== undefined, id);
  const ssoProviders = useSsoProviders();
  const isSsoAccount = useIsSsoAccount(user);
  // Here and not in the SSO topic, which disappears with the link on narrow screens.
  useKeepFocus(user && isSsoLinkedUser(user));

  const providersById = useMemo(
    () => new Map((ssoProviders ?? []).map((provider: SsoProvider) => [provider.id, provider])),
    [ssoProviders],
  );

  // Never render the page around a missing user: its title would read "<username> (ID: )" (ATT-1330).
  if (isNotFoundError(userError) || (!user && isNotFoundError(loadError))) {
    return <UserNotFound />;
  }

  if (!user) {
    if (loadError) {
      return <UserLoadError isRetrying={isFetchingUser} onRetry={() => void refetchUser()} />;
    }
    // `isPending`, not `isLoading`: an offline browser pauses the query (pending, not fetching).
    if (isPendingUser) {
      return (
        <div className="flex justify-center py-12">
          <Spinner aria-label={t('loading')} data-cy="user-details-loading" />
        </div>
      );
    }
    return <UserNotFound />;
  }

  const variant = isSidePanel ? 'line' : 'tile';
  const mayManageAccess = hasPermission('resources.access.manage') || hasPermission('resources.update');
  const topics = {
    roles: <RolesTopic userId={id} variant={variant} providersById={providersById} roleIdToAssign={roleIdToAssign} />,
    password: <PasswordTopic userId={id} variant={variant} />,
    twoFactor: <TwoFactorTopic userId={id} variant={variant} />,
    sso: <SsoTopic userId={id} variant={variant} providersById={providersById} />,
    rfidCards: <RfidCardsTopic userId={id} variant={variant} />,
    profile: <ProfileTopic userId={id} variant={variant} />,
    statistics:
      isSidePanel && hasPermission('resources.reports.export') ? (
        <Button
          variant="outline"
          fullWidth
          className="mt-4"
          onPress={() => navigate(`/statistics?users=${id}`)}
          data-cy="user-details-statistics"
        >
          <ChartColumnIcon className="size-4" aria-hidden="true" />
          {t('statistics')}
        </Button>
      ) : null,
    account: (
      <div className={isSidePanel ? 'mt-2' : 'contents'}>
        <AccountTopic userId={id} variant={variant} />
      </div>
    ),
  };
  // On a phone the most frequent tasks come first; a linked user's SSO tile takes the place of the password tile.
  const order: (keyof typeof topics)[] = isSidePanel
    ? ['roles', 'password', 'twoFactor', 'sso', 'rfidCards', 'profile', 'statistics', 'account']
    : [isSsoAccount ? 'sso' : 'password', 'rfidCards', 'roles', 'twoFactor', 'profile', 'account'];

  let layout = 'flex flex-col gap-6';
  if (isSidePanel) {
    layout = mayManageAccess
      ? 'grid grid-cols-[17rem_minmax(0,1fr)] items-start gap-8 xl:grid-cols-[19rem_minmax(0,1fr)]'
      : 'max-w-md';
  }

  return (
    // Keyed: nothing opened or typed for one user carries over to the next.
    <div key={id} className={layout} data-cy="user-details-sections">
      <div className="flex min-w-0 flex-col gap-3">
        <UserHeader userId={id} isSidePanel={isSidePanel} />
        <AccountLockoutNotice userId={id} />
        <DisabledNotice userId={id} />
        <div className={isSidePanel ? 'flex flex-col' : 'grid grid-cols-2 gap-3 md:grid-cols-3'}>
          {order.map((topic) => (
            <Fragment key={topic}>{topics[topic]}</Fragment>
          ))}
        </div>
      </div>
      {mayManageAccess ? <ResourceAccessSection userId={id} /> : null}
    </div>
  );
}
