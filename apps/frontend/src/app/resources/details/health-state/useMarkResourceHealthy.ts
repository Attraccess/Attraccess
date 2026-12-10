import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useClearResourceHealthEntry, useGetResourceHealthKey } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../components/toastProvider';
import de from './de.json';
import en from './en.json';

/** Clears one unhealthy entry, with its toasts. Shared by the health warning and the overview's attention items. */
export function useMarkResourceHealthy(resourceId: number) {
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const { success, error } = useToastMessage();
  const { mutate, isPending } = useClearResourceHealthEntry(undefined, {
    onSuccess: () => {
      success({ title: t('actions.markHealthySuccess') });
      void queryClient.invalidateQueries({ queryKey: [useGetResourceHealthKey] });
    },
    onError: () => error({ title: t('actions.markHealthyError') }),
  });

  return { markHealthy: (entryId: number) => mutate({ path: { resourceId, entryId } }), isPending };
}
