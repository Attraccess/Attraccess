import { useMemo } from 'react';
import { Alert, Separator, Spinner } from '@heroui/react';
import { formatUserDisplayName } from '@attraccess/shared';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { GetUserSsoLinkResponse, SsoProvider, User } from '@attraccess/react-query-client';
import { getSsoAuthenticationDetails } from '../../../../../components/userNameForm/getSsoAuthenticationDetails';
import { getSsoProviderLabel } from '../../../../../components/userNameForm/getSsoProviderLabel';
import { useAuth } from '../../../../../hooks/useAuth';
import { DisconnectSso } from './DisconnectSso';
import en from '../../en.json';
import de from '../../de.json';

interface SsoDetailsProps {
  user: User;
  providersById: Map<number, SsoProvider>;
  link?: GetUserSsoLinkResponse;
  isFetching: boolean;
  isError: boolean;
  onRetry: () => void;
}

/** The user's SSO link: which provider, whether it still exists, and disconnecting from it. */
export function SsoDetails(props: Readonly<SsoDetailsProps>) {
  const { user, providersById, link, isFetching, isError, onRetry } = props;
  const { t } = useTranslations({ en, de });
  const { user: me, hasPermission } = useAuth();
  const ssoDetails = useMemo(() => getSsoAuthenticationDetails(user), [user]);
  const name = formatUserDisplayName(user);
  const mayDisconnect = hasPermission('users.update');
  const getsEmail = mayDisconnect && link?.emailConfigured && !user.isDisabled && me?.id !== user.id;

  return (
    <div className="flex flex-col gap-4" data-cy="user-details-sso-section">
      {isFetching && !link ? (
        <div role="status" className="flex items-center gap-2" data-cy="user-sso-link-loading">
          <Spinner size="sm" />
          <span>{t('sso.loading')}</span>
        </div>
      ) : null}
      {isError && !isFetching && !link ? (
        <Alert status="danger" role="alert" data-cy="user-sso-link-failed">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t('sso.linkFailed')}</Alert.Description>
            <Button size="sm" variant="secondary" onPress={onRetry} className="mt-2">
              {t('sso.retry')}
            </Button>
          </Alert.Content>
        </Alert>
      ) : null}
      {link?.providerDeleted ? (
        <Alert status="warning" data-cy="user-sso-provider-deleted">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t('sso.providerDeleted')}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {ssoDetails.map((detail, index) => {
        const providerName = detail.providerId ? providersById.get(detail.providerId)?.name : undefined;
        const providerLabel = getSsoProviderLabel(detail, providersById);
        const itemKey = `${detail.providerId ?? 'unknown'}-${detail.ssoSubject ?? 'unknown'}-${
          detail.providerType ?? 'unknown'
        }`;
        return (
          <div key={itemKey} className="flex flex-col gap-3">
            <div>
              <p className="text-sm text-muted">{t('sso.provider')}</p>
              <p className="wrap-anywhere">
                {providerLabel}
                {providerName && detail.providerType ? ` (${detail.providerType})` : ''}
              </p>
            </div>
            <div>
              <p className="text-sm text-muted">{t('sso.userId')}</p>
              <p className="font-mono text-sm break-all">{detail.ssoSubject ?? '-'}</p>
            </div>
            {index < ssoDetails.length - 1 ? <Separator /> : null}
          </div>
        );
      })}
      {ssoDetails.length > 0 && link?.linked && !link.providerDeleted ? (
        <p className="text-sm text-muted">
          {t('sso.explanation', { name })}
          {getsEmail ? ` ${t('sso.afterDisconnect', { name })}` : null}
        </p>
      ) : null}
      {ssoDetails.length > 0 && link?.linked && mayDisconnect ? (
        <DisconnectSso
          userId={user.id}
          name={formatUserDisplayName(user)}
          isSelf={me?.id === user.id}
          isDisabledAccount={user.isDisabled}
          link={link}
        />
      ) : null}
    </div>
  );
}
