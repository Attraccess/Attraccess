import { useState } from 'react';
import { SsoProvider, useGetOneUserById, useGetUserSsoLink } from '@attraccess/react-query-client';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { LinkIcon } from 'lucide-react';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';
import { getSsoAuthenticationDetails } from '../../../../../components/userNameForm/getSsoAuthenticationDetails';
import { getSsoProviderLabel } from '../../../../../components/userNameForm/getSsoProviderLabel';
import { useAuth } from '../../../../../hooks/useAuth';
import { DisconnectSso } from '../ssoSection/DisconnectSso';
import { SsoDetails } from '../ssoSection/SsoDetails';
import { UserSheet } from '../UserSheet';
import { TopicEntry, type TopicVariant } from './TopicEntry';
import en from '../../en.json';
import de from '../../de.json';

interface SsoTopicProps {
  userId: number;
  variant: TopicVariant;
  providersById: Map<number, SsoProvider>;
}

/**
 * Whether the user is linked to SSO. The side panel offers disconnecting at once, and the provider's name opens the
 * details; the tile, which only linked users have, opens the details. Hidden without the SSO module.
 */
export function SsoTopic({ userId, variant, providersById }: Readonly<SsoTopicProps>) {
  const { t } = useTranslations({ en, de });
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const license = useModuleLicense('sso').status;
  const isHidden = license === 'missing' || license === 'loading';
  const ssoDetails = getSsoAuthenticationDetails(user);
  const isLinked = ssoDetails.length > 0;
  // says whether the provider was deleted: the provider list is also empty when it could not be loaded
  const query = useGetUserSsoLink({ path: { id: userId } }, undefined, { enabled: isLinked && !isHidden });
  const [isOpen, setIsOpen] = useState(false);
  // Disconnecting leaves nothing to show.
  if (isOpen && !isLinked) setIsOpen(false);
  if (!user || isHidden || (variant === 'tile' && !isLinked)) return null;

  const link = query.data;
  const names = ssoDetails.map((detail) => getSsoProviderLabel(detail, providersById)).join(', ');
  const failed = query.isError && !query.isFetching && !link;
  let value: string = isLinked ? names : t('sso.notLinkedChip');
  if (link?.providerDeleted) value = t('sso.providerDeletedShort', { provider: names });
  if (failed) value = t('sso.linkFailed');

  return (
    <>
      {variant === 'tile' ? (
        <TopicEntry
          variant="tile"
          icon={<LinkIcon />}
          label={t('sso.title')}
          value={value}
          isAttention={link?.providerDeleted || failed}
          action={{ label: t('open'), onPress: () => setIsOpen(true) }}
          data-cy="user-topic-sso"
        />
      ) : (
        <div
          className="flex items-center justify-between gap-3 border-b border-separator py-3"
          data-cy="user-topic-sso"
        >
          <div className="min-w-0">
            <p className="text-sm text-muted">{t('sso.title')}</p>
            {isLinked ? (
              <Button
                variant="ghost"
                className="h-auto min-w-0 justify-start p-0 text-left text-base font-normal whitespace-normal wrap-anywhere"
                onPress={() => setIsOpen(true)}
                aria-haspopup="dialog"
                data-cy="user-topic-sso-details"
              >
                {value}
              </Button>
            ) : (
              <p>{value}</p>
            )}
          </div>
          {failed ? (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 text-accent"
              aria-label={`${t('sso.retry')}: ${t('sso.title')}`}
              onPress={() => void query.refetch()}
              data-cy="user-topic-sso-retry"
            >
              {t('sso.retry')}
            </Button>
          ) : null}
          {link?.linked && hasPermission('users.update') ? (
            <DisconnectSso
              userId={userId}
              name={formatUserDisplayName(user)}
              isSelf={me?.id === userId}
              isDisabledAccount={user.isDisabled}
              link={link}
              isCompact
            />
          ) : null}
        </div>
      )}
      <UserSheet isOpen={isOpen} onClose={() => setIsOpen(false)} title={t('sso.sheetTitle')}>
        <SsoDetails
          user={user}
          providersById={providersById}
          link={link}
          isFetching={query.isFetching}
          isError={query.isError}
          onRetry={() => void query.refetch()}
        />
      </UserSheet>
    </>
  );
}
