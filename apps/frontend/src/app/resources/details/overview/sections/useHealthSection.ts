import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { healthEntryPlugin } from '@attraccess/shared';
import type { ResourceSlotContext } from '@attraccess/plugins-frontend-sdk';
import { useGetResourceHealth } from '@attraccess/react-query-client';
import { useMarkResourceHealthy } from '../../health-state/useMarkResourceHealthy';
import type { SectionState } from '../model/types';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

/** Attention only: one item per unhealthy entry, fixed in place. */
export function useHealthSection({ resourceId }: ResourceSlotContext): SectionState {
  const { t } = useTranslations({ en, de });
  const { data: health } = useGetResourceHealth({ path: { resourceId } }, undefined, { refetchInterval: 5000 });
  const { markHealthy, isPending } = useMarkResourceHealthy(resourceId);

  const sourceOf = (identifier: string | undefined) => {
    const plugin = healthEntryPlugin(identifier);
    return plugin ? t('health.plugin', { plugin }) : identifier || t('health.resource');
  };

  return {
    attention: (health?.unhealthyEntries ?? []).map((entry) => ({
      id: String(entry.id),
      severity: 'danger',
      // An unhealthy entry refuses session starts to everyone who cannot manage maintenance.
      blocking: true,
      title: t('health.title', { identifier: sourceOf(entry.identifier) }),
      detail: entry.reason || undefined,
      action: { label: t('health.action'), isPending, onPress: () => markHealthy(entry.id) },
    })),
  };
}
