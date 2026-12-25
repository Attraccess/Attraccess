import { useMemo } from 'react';
import { Alert, Button, Chip, Separator, Spinner } from '@heroui/react';
import { LinkIcon } from 'lucide-react';
import { formatUserDisplayName } from '@attraccess/shared';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { SsoProvider, User, useGetUserSsoLink } from '@attraccess/react-query-client';
import { FlatSection } from '../../../../../components/flatSection';
import { getSsoAuthenticationDetails } from '../../../../../components/userNameForm/getSsoAuthenticationDetails';
import { useAuth } from '../../../../../hooks/useAuth';
import { DisconnectSso } from './DisconnectSso';
import en from '../../en.json';
import de from '../../de.json';

interface Props {
  user: User;
  isSelf: boolean;
  providersById: Map<number, SsoProvider>;
}

/** The user's SSO link: which provider, whether it still exists, and disconnecting from it. */
export function UserSsoSection({ user, isSelf, providersById }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const ssoDetails = useMemo(() => getSsoAuthenticationDetails(user), [user]);
  // says whether the provider was deleted: the provider list is also empty when it could not be loaded
  const {
    data: link,
    isError,
    isFetching,
    refetch,
  } = useGetUserSsoLink({ path: { id: user.id } }, undefined, {
    enabled: ssoDetails.length > 0,
  });

  return (
    <FlatSection
      icon={<LinkIcon size={16} />}
      title={t('sso.title')}
      data-cy="user-details-sso-section"
      actions={
        <Chip
          color={ssoDetails.length > 0 ? 'accent' : 'default'}
          variant={ssoDetails.length > 0 ? 'secondary' : 'primary'}
        >
          {ssoDetails.length > 0 ? t('sso.linked', { count: ssoDetails.length }) : t('sso.notLinkedChip')}
        </Chip>
      }
    >
      <div className="flex flex-col gap-4">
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
              <Button size="sm" variant="secondary" onPress={() => void refetch()} className="mt-2">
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
        {ssoDetails.length === 0 ? (
          <div className="flex items-center gap-2">
            <Chip color="default" variant="soft">
              {t('sso.notLinked')}
            </Chip>
            <span className="text-sm text-default-500">{t('sso.notLinkedHint')}</span>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {ssoDetails.map((detail, index) => {
              const providerName = detail.providerId ? providersById.get(detail.providerId)?.name : undefined;
              const providerLabel =
                providerName ??
                (detail.providerType && detail.providerId
                  ? `${detail.providerType} #${detail.providerId}`
                  : (detail.providerType ?? '-'));
              const itemKey = `${detail.providerId ?? 'unknown'}-${detail.ssoSubject ?? 'unknown'}-${
                detail.providerType ?? 'unknown'
              }`;
              return (
                <div key={itemKey} className="flex flex-col gap-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs uppercase tracking-wide text-default-500">{t('sso.provider')}</span>
                    <div className="text-sm font-semibold text-default-900 break-words">{providerLabel}</div>
                    <div className="text-xs text-default-500">{detail.providerType ?? '-'}</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs uppercase tracking-wide text-default-500">{t('sso.userId')}</span>
                    <div className="font-mono text-xs text-default-800 break-all">{detail.ssoSubject ?? '-'}</div>
                  </div>
                  {index < ssoDetails.length - 1 ? <Separator /> : null}
                </div>
              );
            })}
          </div>
        )}
        {ssoDetails.length > 0 && link?.linked && hasPermission('users.update') ? (
          <DisconnectSso
            userId={user.id}
            name={formatUserDisplayName(user)}
            isSelf={isSelf}
            isDisabledAccount={user.isDisabled}
            link={link}
          />
        ) : null}
      </div>
    </FlatSection>
  );
}
