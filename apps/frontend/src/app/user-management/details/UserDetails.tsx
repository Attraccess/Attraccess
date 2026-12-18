import { useNavigate } from 'react-router-dom';
import { UserPermissionForm } from './components/permissionsForm/index';
import { SetPasswordForm } from './components/setPasswordForm/index';
import { ChangeUsernameForm } from './components/changeUsername/index';
import { ChangeNameForm } from './components/changeName';
import { formatUserDisplayName, hasUserName } from '@attraccess/shared';
import { ChangeEmailForm } from './components/changeEmail/index';
import { Chip, Separator, Spinner } from '@heroui/react';
import { EffectivePermissionsSection } from './components/EffectivePermissionsSection';
import { useSsoProviders } from '../useSsoProviders';
import { getSsoAuthenticationDetails } from '../../../components/userNameForm/getSsoAuthenticationDetails';
import {
  AlertTriangleIcon,
  KeyRoundIcon,
  LinkIcon,
  ListChecksIcon,
  ShieldIcon,
  UserIcon,
  CreditCardIcon,
} from 'lucide-react';
import { FlatSection } from '../../../components/flatSection';
import {
  ApiError,
  SsoProvider,
  SsoProviderType,
  useDeleteUser,
  useGetOneUserById,
} from '@attraccess/react-query-client';
import { ConfirmableButton, PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useMemo } from 'react';
import en from './en.json';
import de from './de.json';
import { useToastMessage } from '../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import { useAuth } from '../../../hooks/useAuth';
import { useModuleLicense } from '../../../components/licenseRefusal/useModuleLicense';
import { getSsoManagedPermissionKeys, hasConfiguredPermissionMapping } from '@attraccess/shared';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { useLastQueryError } from '../../../api/useLastQueryError';
import { UserNotFound } from './UserNotFound';
import { UserLoadError } from './UserLoadError';
import { UserAccessSection } from './components/UserAccessSection';
import { TwoFactorRecoverySection } from './components/twoFactorRecovery';

export function UserDetails({ id, roleIdToAssign }: { id: number; roleIdToAssign?: number }) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });

  const navigate = useNavigate();
  const toast = useToastMessage();
  const { user: me, hasPermission } = useAuth();

  const {
    data: user,
    isPending: isPendingUser,
    isFetching: isFetchingUser,
    error: userError,
    refetch: refetchUser,
  } = useGetOneUserById({ path: { id } });
  // Kept through a retry, which clears `error` while it runs.
  const loadError = useLastQueryError(userError, user !== undefined, id);
  const hasAttractap = useModuleLicense('attractap').status === 'licensed';
  const ssoProviders = useSsoProviders();

  const providersById = useMemo(
    () => new Map((ssoProviders ?? []).map((provider: SsoProvider) => [provider.id, provider])),
    [ssoProviders],
  );
  const ssoDetails = useMemo(() => getSsoAuthenticationDetails(user), [user]);

  const ssoManagedProviders = useMemo(() => {
    if (ssoDetails.length === 0) {
      return [];
    }

    const labels = new Set<string>();

    ssoDetails.forEach((detail) => {
      if (!detail.providerId || !detail.providerType) {
        return;
      }

      const provider = providersById.get(detail.providerId);
      if (!provider) {
        return;
      }

      const roleMappings =
        detail.providerType === SsoProviderType.OIDC
          ? provider.oidcConfiguration?.roleMappings
          : detail.providerType === SsoProviderType.SAML
            ? provider.samlConfiguration?.roleMappings
            : undefined;

      if (hasConfiguredPermissionMapping(roleMappings)) {
        labels.add(provider.name ?? `${detail.providerType} #${detail.providerId}`);
      }
    });

    return Array.from(labels);
  }, [providersById, ssoDetails]);

  const ssoManagedPermissionKeys = useMemo(() => {
    const keys = new Set<string>();

    ssoDetails.forEach((detail) => {
      if (!detail.providerId || !detail.providerType) {
        return;
      }

      const provider = providersById.get(detail.providerId);
      if (!provider) {
        return;
      }

      const roleMappings =
        detail.providerType === SsoProviderType.OIDC
          ? provider.oidcConfiguration?.roleMappings
          : detail.providerType === SsoProviderType.SAML
            ? provider.samlConfiguration?.roleMappings
            : undefined;

      getSsoManagedPermissionKeys(roleMappings).forEach((key) => keys.add(key));
    });

    return keys;
  }, [providersById, ssoDetails]);

  const isSelf = !!me && !!user && me.id === user.id;
  const { mutateAsync: deleteUser, isPending: isDeleting } = useDeleteUser(undefined, {
    onSuccess: () => {
      toast.success({
        title: t('delete.success.title'),
        description: t('delete.success.description', { name: user ? formatUserDisplayName(user) : '' }),
      });
      navigate('/users');
    },
    onError: (error) => {
      toast.apiError({
        error: error as ApiError,
        t,
        tExists,
        baseTranslationKey: 'apiErrors',
      });
    },
  });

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

  return (
    <div>
      <PageHeader
        title={
          hasUserName(user)
            ? `${formatUserDisplayName(user)} (${user.username}, ID: ${user.id})`
            : `${user.username} (ID: ${user.id})`
        }
        subtitle={
          user.isDisabled || user.externalIdentifier ? (
            <span className="flex flex-wrap items-center gap-2">
              {user.isDisabled ? (
                <Chip color="danger" variant="soft" size="sm" data-cy="user-details-disabled-chip">
                  {t('disabledChip')}
                </Chip>
              ) : null}
              {user.externalIdentifier
                ? t('details.externalIdentifier', { identifier: user.externalIdentifier })
                : null}
            </span>
          ) : undefined
        }
        backTo="/users"
        actions={[
          {
            key: 'rfid-cards',
            label: t('rfidCards.manage'),
            icon: <CreditCardIcon />,
            isHidden: !hasAttractap || !hasPermission('users.rfid-cards.manage'),
            onPress: () => navigate(`/users/${id}/rfid-cards`),
          },
        ]}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-start" data-cy="user-details-sections">
        <FlatSection icon={<UserIcon size={16} />} title={t('profile.title')} data-cy="user-details-profile-section">
          <div className="flex flex-col gap-6">
            <ChangeNameForm userId={user.id} />
            <ChangeUsernameForm userId={user.id} />
            <ChangeEmailForm userId={user.id} />
          </div>
        </FlatSection>

        <FlatSection
          icon={<ShieldIcon size={16} />}
          title={t('security.title')}
          data-cy="user-details-security-section"
        >
          <SetPasswordForm userId={user.id} username={user.username} />
        </FlatSection>

        <FlatSection
          icon={<KeyRoundIcon size={16} />}
          title={t('permissions.title')}
          data-cy="user-details-permissions-section"
        >
          <UserPermissionForm
            user={user}
            ssoManagedProviders={ssoManagedProviders}
            ssoManagedPermissionKeys={ssoManagedPermissionKeys}
            providersById={providersById}
            roleIdToAssign={roleIdToAssign}
          />
        </FlatSection>

        <FlatSection
          icon={<ListChecksIcon size={16} />}
          title={t('effectivePermissions.title')}
          data-cy="user-details-effective-permissions-section"
        >
          <EffectivePermissionsSection userId={id} />
        </FlatSection>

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
          </div>
        </FlatSection>

        <TwoFactorRecoverySection userId={user.id} />

        <UserAccessSection userId={user.id} />

        <FlatSection
          icon={<AlertTriangleIcon size={16} className="text-danger" />}
          title={t('delete.title')}
          data-cy="user-details-delete-section"
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm text-default-500">{t('delete.description')}</p>
            <div className="flex w-full justify-end">
              <ConfirmableButton
                label={t('delete.actions.open')}
                status="error"
                isDisabled={isSelf}
                isPending={isDeleting}
                buttonProps={{ variant: 'danger-soft' }}
                confirm={{
                  title: t('delete.modal.title'),
                  message: t('delete.modal.description'),
                  confirmLabel: t('delete.actions.confirm'),
                  cancelLabel: t('delete.actions.cancel'),
                  confirmDataCy: 'admin-delete-user-confirm-button',
                }}
                onConfirm={() => user && deleteUser({ path: { id: user.id } })}
                data-cy="admin-delete-user-open-modal"
              />
            </div>
            {isSelf ? <p className="text-xs text-default-400">{t('delete.selfDisabled')}</p> : null}
          </div>
        </FlatSection>
      </div>
    </div>
  );
}
