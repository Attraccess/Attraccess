import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { HEALTH_STATES, type HealthState, type MatterNodeSummary } from '../devices/api';
import type { HealthLevel } from '../healthLevel';
import { HealthCard } from './HealthCard';

/** States that say something about a device's reachability; unknown and detached ones say nothing. */
const KNOWN_STATES: readonly HealthState[] = ['reachable', 'sleeping', 'stale', 'unreachable', 'faulted'];

/**
 * Devices that cannot be used decide the level; sleeping and stale ones are expected and only warn when stale. Only
 * devices whose health is known count: a fleet of unknown devices (no sidecar connection) is unknown, never fine.
 */
export function deviceHealthLevel(counts: Readonly<Partial<Record<HealthState, number>>>): HealthLevel {
  if ((counts.unreachable ?? 0) > 0 || (counts.faulted ?? 0) > 0) return 'danger';
  if ((counts.stale ?? 0) > 0) return 'warning';
  const known = KNOWN_STATES.reduce((sum, state) => sum + (counts[state] ?? 0), 0);
  return known === 0 ? 'unknown' : 'ok';
}

/** How many active devices are reachable, sleeping, stale, unreachable or faulted, and how many have a live subscription. */
export function DeviceHealthCard({
  nodes,
  error,
  loading,
}: Readonly<{ nodes: MatterNodeSummary[] | null; error: string | null; loading: boolean }>) {
  const { t } = useMatterTranslations();
  const counts: Partial<Record<HealthState, number>> = {};
  for (const node of nodes ?? []) {
    const state = node.health?.state ?? 'unknown';
    counts[state] = (counts[state] ?? 0) + 1;
  }
  const level = nodes ? deviceHealthLevel(counts) : 'unknown';
  const listed = HEALTH_STATES.filter((state) => (counts[state] ?? 0) > 0);
  // Only nodes the sidecar reported on count; `unknown` (no sidecar connection) says nothing about subscriptions.
  const reported = (nodes ?? []).filter((node) => node.health && node.health.state !== 'unknown');
  const subscribed = reported.filter((node) => node.health?.subscriptionActive).length;
  return (
    <HealthCard
      title={t('health.devices.title')}
      level={level}
      levelLabel={t(`health.levels.${level}`)}
      fix={{ tab: 'devices', label: t('health.fix.devices') }}
      loading={loading && !nodes}
      dataCy="matter-health-devices"
    >
      {error && !nodes && (
        <StatusAlert status="danger" title={t('health.loadError')} data-cy="matter-health-devices-error">
          {error}
        </StatusAlert>
      )}
      {nodes && (
        <p className="mt:text-muted" data-cy="matter-health-device-counts">
          {listed.length === 0
            ? t('health.devices.none')
            : listed.map((state) => `${t(`devices.health.state.${state}`)}: ${counts[state]}`).join(' · ')}
        </p>
      )}
      {reported.length > 0 && (
        <p className="mt:text-muted" data-cy="matter-health-subscription-counts">
          {t('health.devices.subscriptions', { active: subscribed, inactive: reported.length - subscribed })}
        </p>
      )}
    </HealthCard>
  );
}
