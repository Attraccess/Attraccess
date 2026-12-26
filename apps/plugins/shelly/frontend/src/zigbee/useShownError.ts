import { useCallback } from 'react';
import { useShellyTranslations } from '../i18n';
import { SwitchError } from './switchRun';

/** What the ErrorAlert of a Zigbee view gets: a step that failed for a reason of its own is told in words. */
export function useShownError(): (error: Error | null) => Error | null {
  const { t } = useShellyTranslations();
  return useCallback(
    (error) => (error instanceof SwitchError ? new Error(t(`zigbee.errors.${error.code}`)) : error),
    [t],
  );
}
