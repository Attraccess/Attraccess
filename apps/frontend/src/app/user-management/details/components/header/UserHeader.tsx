import { useNavigate } from 'react-router-dom';
import { useGetOneUserById, useGetUserLockout } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { AttraccessUser, Button, PageHeaderActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName, hasUserName } from '@attraccess/shared';
import { ArrowLeftIcon, ChartColumnIcon } from 'lucide-react';
import { useAuth } from '../../../../../hooks/useAuth';
import en from '../../en.json';
import de from '../../de.json';

interface UserHeaderProps {
  userId: number;
  /** In the side panel the avatar sits above the name, and Statistics is a button further down. */
  isSidePanel: boolean;
}

/** Who the account belongs to and what state it is in. */
export function UserHeader({ userId, isSidePanel }: Readonly<UserHeaderProps>) {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  // Without `users.update` the lockout stays unknown, and the account reads as active.
  const { data: lockout } = useGetUserLockout({ path: { id: userId } }, undefined, {
    enabled: hasPermission('users.update'),
  });
  if (!user) return null;

  let status = {
    label: t('status.active'),
    color: 'success' as 'success' | 'danger',
    dataCy: 'user-details-status-chip',
  };
  if (user.isDisabled) status = { label: t('disabledChip'), color: 'danger', dataCy: 'user-details-disabled-chip' };
  else if (lockout?.lockedUntil) status = { ...status, label: t('status.locked'), color: 'danger' };

  const name = hasUserName(user) ? formatUserDisplayName(user) : user.username;

  return (
    <header className={isSidePanel ? 'flex flex-col gap-3' : 'flex items-center gap-3'} data-cy="user-details-header">
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          isIconOnly
          aria-label={t('back')}
          onPress={() => navigate('/users', { state: { vtBack: true } })}
          data-cy="back-button"
        >
          <ArrowLeftIcon className="size-5" />
        </Button>
        <div className="[&_.avatar]:size-14">
          <AttraccessUser user={user} variant="mini" interactive={false} />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 tabIndex={-1} className="text-2xl font-semibold tracking-tight wrap-anywhere">
            {name}
          </h1>
          <Chip color={status.color} variant="soft" size="sm" data-cy={status.dataCy}>
            {status.label}
          </Chip>
        </div>
        <p className="text-sm text-muted wrap-anywhere">
          {t('usernameAndId', { username: user.username, id: user.id })}
        </p>
        {user.externalIdentifier ? (
          <p className="text-sm text-muted wrap-anywhere">
            {t('details.externalIdentifier', { identifier: user.externalIdentifier })}
          </p>
        ) : null}
      </div>
      {isSidePanel ? null : (
        <PageHeaderActions
          maxVisible={0}
          actions={[
            {
              key: 'statistics',
              label: t('statistics'),
              icon: <ChartColumnIcon className="size-4" />,
              isHidden: !hasPermission('resources.reports.export'),
              onPress: () => navigate(`/statistics?users=${userId}`),
            },
          ]}
        />
      )}
    </header>
  );
}
