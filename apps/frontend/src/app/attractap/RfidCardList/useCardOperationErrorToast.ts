import { useCallback } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ApiError } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';

/**
 * The server refuses a card operation with a code (READER_OFFLINE, READER_BUSY,
 * READER_FIRMWARE_UPDATE_REQUIRED, READER_NOT_ALLOWED_TO_WRITE_CARDS, CARD_OWNER_DELETED) that the shared API error
 * translations turn into a reason the user can act on.
 */
export function useCardOperationErrorToast() {
  const { t, tExists } = useTranslations({
    en: { api: API_ERROR_TRANSLATIONS_EN },
    de: { api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  return useCallback(
    (error: unknown) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
    [toast, t, tExists],
  );
}
