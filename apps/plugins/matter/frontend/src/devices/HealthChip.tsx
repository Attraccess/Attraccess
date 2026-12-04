import { Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import type { HealthState } from './api';

/** Sleeping is a device inside its expected silence: neutral, never the danger colour of an unreachable one. */
export const HEALTH_COLOR = {
  reachable: 'success',
  sleeping: 'accent',
  stale: 'warning',
  unreachable: 'danger',
  faulted: 'danger',
  detached: 'default',
  unknown: 'default',
} as const satisfies Record<HealthState, string>;

/** A node's derived health, as reported by the plugin (reachable, sleeping, stale, unreachable, ...). */
export function HealthChip({ state, size }: Readonly<{ state: HealthState; size?: 'sm' | 'md' | 'lg' }>) {
  const { t } = useMatterTranslations();
  return (
    <Chip color={HEALTH_COLOR[state]} variant="soft" size={size} data-cy={`matter-health-${state}`}>
      {t(`devices.health.state.${state}`)}
    </Chip>
  );
}
