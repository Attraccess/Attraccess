import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { AlertStatusIcon, Button, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError, UseGetUserLockoutKeyFn, useGetUserLockout, useUnlockUser } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import { useAuth } from '../../../../hooks/useAuth';
import de from '../de.json';
import en from '../en.json';

const REFRESH_WHILE_LOCKED_MS = 30_000;

interface Props {
  userId: number;
}

/** Shows that an account is locked after too many wrong passwords, and unlocks it. Hidden without `users.update`. */
export function AccountLockoutNotice({ userId }: Readonly<Props>) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const formatDateTime = useDateTimeFormatter();
  const { hasPermission } = useAuth();
  const mayUnlock = hasPermission('users.update');

  const { data: lockout, isLoadingError } = useGetUserLockout({ path: { id: userId } }, undefined, {
    enabled: mayUnlock,
    // The lock ends by itself.
    refetchInterval: (query) => (query.state.data?.lockedUntil ? REFRESH_WHILE_LOCKED_MS : false),
  });

  const { mutate: unlock, isPending } = useUnlockUser(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: UseGetUserLockoutKeyFn({ path: { id: userId } }) });
      toast.success({ title: t('lockout.success.title'), description: t('lockout.success.description') });
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    },
  });

  // Without the answer, showing nothing would read as "not locked".
  if (mayUnlock && isLoadingError) {
    return (
      <Alert status="danger" data-cy="user-details-lockout-error">
        <AlertStatusIcon status="danger" />
        <AlertContent>
          <AlertDescription>{t('lockout.loadError')}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  if (!mayUnlock || !lockout?.lockedUntil) return null;

  return (
    <Alert status="warning" data-cy="user-details-lockout">
      <AlertStatusIcon status="warning" />
      <AlertContent>
        <AlertTitle>{t('lockout.lockedUntil', { time: formatDateTime(lockout.lockedUntil) })}</AlertTitle>
        <AlertDescription>{t('lockout.description')}</AlertDescription>
        <Button
          variant="secondary"
          size="sm"
          className="mt-2"
          isPending={isPending}
          onPress={() => unlock({ path: { id: userId } })}
          data-cy="admin-unlock-user-button"
        >
          {t('lockout.unlock')}
        </Button>
      </AlertContent>
    </Alert>
  );
}
