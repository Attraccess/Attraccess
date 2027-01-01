import { ApiError, UseGetOneUserByIdKeyFn, useFindManyKey, useSetUserDisabled } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import en from '../en.json';
import de from '../de.json';

/** Disables or enables an account and says so. Shared by UserAccessSection and DisabledNotice. */
export function useSetUserDisabledState(userId: number) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  return useSetUserDisabled(undefined, {
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: UseGetOneUserByIdKeyFn({ path: { id: userId } }) });
      queryClient.invalidateQueries({ queryKey: [useFindManyKey] });
      toast.success({
        title: t(updated.isDisabled ? 'disable.success.disabled' : 'disable.success.enabled'),
        description: t(
          updated.isDisabled ? 'disable.success.disabledDescription' : 'disable.success.enabledDescription',
          { name: formatUserDisplayName(updated) },
        ),
      });
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    },
  });
}
