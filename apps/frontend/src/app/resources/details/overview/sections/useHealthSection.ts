import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import {
  useClearResourceHealthEntry,
  useGetResourceHealth,
  useGetResourceHealthKey,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../../components/toastProvider';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

/** Attention only: one item per unhealthy entry, fixed in place. */
export function useHealthSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const { data: health } = useGetResourceHealth({ path: { resourceId } }, undefined, { refetchInterval: 5000 });
  const clear = useClearResourceHealthEntry(undefined, {
    onSuccess: () => {
      toast.success({ title: t('health.cleared') });
      void queryClient.invalidateQueries({ queryKey: [useGetResourceHealthKey] });
    },
    onError: () => toast.error({ title: t('health.failed') }),
  });
  const { mutate, isPending } = clear;

  return {
    attention: (health?.unhealthyEntries ?? []).map((entry) => ({
      id: String(entry.id),
      severity: 'danger',
      title: t('health.title', { identifier: entry.identifier || t('health.resource') }),
      detail: entry.reason || undefined,
      action: {
        label: t('health.action'),
        isPending,
        onPress: () => mutate({ path: { resourceId, entryId: entry.id } }),
      },
    })),
  };
}
