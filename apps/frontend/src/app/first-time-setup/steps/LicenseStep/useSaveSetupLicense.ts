import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  type FirstTimeSetupStatusDto,
  useApplyFirstTimeSetupSettings,
  UseGetFirstTimeSetupStatusKeyFn,
  UseGetSystemSettingsKeyFn,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

/** Stores a license key without a sign-in; the API refuses an invalid one. For CommunityLicense and LicenseKeyForm. */
export function useSaveSetupLicense(onSuccess: () => void) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { mutate, isPending } = useApplyFirstTimeSetupSettings(undefined, {
    onSuccess() {
      toast.success({ title: t('success.title'), description: t('success.description') });
      queryClient.invalidateQueries({ queryKey: UseGetSystemSettingsKeyFn() });
      // The API stores valid keys only. Known at once, also while a license that changes the plugins restarts the API.
      queryClient.setQueryData<FirstTimeSetupStatusDto>(
        UseGetFirstTimeSetupStatusKeyFn(),
        (status) => status && { ...status, stepsCompleted: { ...status.stepsCompleted, license: true } },
      );
      queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
      onSuccess();
    },
    onError(error) {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    },
  });
  return { save: (licenseKey: string) => mutate({ body: { app: { licenseKey } } }), isSaving: isPending };
}
