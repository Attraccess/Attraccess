import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { FabricStatus } from '../fabric/api';
import { useMatterTranslations } from '../i18n';
import { HealthCard, type HealthLevel } from './HealthCard';

/** The fabric: whether the sidecar has one. */
export function FabricHealthCard({
  status,
  error,
  loading = false,
}: Readonly<{ status: FabricStatus | null; error: string | null; loading?: boolean }>) {
  const { t } = useMatterTranslations();
  let level: HealthLevel = 'unknown';
  let key = 'unknown';
  if (status) {
    if (!status.connected) [level, key] = ['unknown', 'unreachable'];
    else if (status.fabric.state === 'uninitialized') [level, key] = ['warning', 'uninitialized'];
    else if (status.fabric.state === 'initialized') [level, key] = ['ok', 'ok'];
  }
  return (
    <HealthCard
      title={t('health.fabric.title')}
      level={level}
      levelLabel={t(`health.fabric.${key}`)}
      fix={{ tab: 'infrastructure', label: t('health.fix.infrastructure') }}
      loading={loading && !status}
      dataCy="matter-health-fabric"
    >
      {error && !status && (
        <StatusAlert status="danger" title={t('health.loadError')} data-cy="matter-health-fabric-error">
          {error}
        </StatusAlert>
      )}
      {status && <p>{t(`health.fabric.text.${key}`)}</p>}
    </HealthCard>
  );
}
