import { Alert, AlertContent, AlertDescription, AlertIndicator, AlertTitle } from '@heroui/react';
import { Button, StatusAlert, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError, UseGetUserLockoutKeyFn, useGetUserLockout, useUnlockUser } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { LockIcon } from 'lucide-react';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import { useAuth } from '../../../../hooks/useAuth';
import de from '../de.json';
import en from '../en.json';
import { useKeepFocus } from './useKeepFocus';

const REFRESH_WHILE_LOCKED_MS = 30_000;

interface Props {
  userId: number;
}

/**
 * Shows that an account is locked after too many wrong passwords, and unlocks it (never your own). Hidden without
 * `users.update`.
 */
export function AccountLockoutNotice({ userId }: Readonly<Props>) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const formatDateTime = useDateTimeFormatter();
  const { hasPermission, user } = useAuth();
  const isSelf = user?.id === userId;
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

  useKeepFocus(lockout && !!lockout.lockedUntil);

  // Without the answer, showing nothing would read as "not locked".
  if (mayUnlock && isLoadingError) {
    return (
      <StatusAlert status="danger" data-cy="user-details-lockout-error">
        {t('lockout.loadError')}
      </StatusAlert>
    );
  }

  if (!mayUnlock || !lockout?.lockedUntil) return null;

  return (
    <Alert status="danger" className="flex-wrap items-center bg-danger/10" data-cy="user-details-lockout">
      <AlertIndicator>
        <LockIcon className="size-5" aria-hidden="true" />
      </AlertIndicator>
      {/* In the narrow side panel the button goes below the text. */}
      <AlertContent className="flex-1 basis-40">
        <AlertTitle>{t('lockout.lockedUntil', { time: formatDateTime(lockout.lockedUntil) })}</AlertTitle>
        <AlertDescription>{t(isSelf ? 'lockout.ownDescription' : 'lockout.description')}</AlertDescription>
      </AlertContent>
      {!isSelf && (
        <Button
          variant="secondary"
          size="sm"
          className="ml-auto shrink-0"
          isPending={isPending}
          onPress={() => unlock({ path: { id: userId } })}
          data-cy="admin-unlock-user-button"
        >
          {t('lockout.unlock')}
        </Button>
      )}
    </Alert>
  );
}
