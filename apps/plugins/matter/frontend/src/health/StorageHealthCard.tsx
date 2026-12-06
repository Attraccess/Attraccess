import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { FabricStatus } from '../fabric/api';
import { STORAGE_LEVEL } from '../fabric/storageState';
import { useMatterTranslations } from '../i18n';
import { HealthCard, type HealthLevel } from './HealthCard';

/** The storage the sidecar runs Matter on: it is Attraccess's, and Matter is paused while it is not attached. */
export function StorageHealthCard({
  status,
  error,
  loading = false,
}: Readonly<{ status: FabricStatus | null; error: string | null; loading?: boolean }>) {
  const { t } = useMatterTranslations();
  const level: HealthLevel = status ? STORAGE_LEVEL[status.storage] : 'unknown';
  return (
    <HealthCard
      title={t('health.storage.title')}
      level={level}
      levelLabel={status ? t(`fabric.storage.${status.storage}.label`) : t('health.levels.unknown')}
      fix={{ tab: 'infrastructure', label: t('health.fix.infrastructure') }}
      loading={loading && !status}
      dataCy="matter-health-storage"
    >
      {error && !status && (
        <StatusAlert status="danger" title={t('health.loadError')} data-cy="matter-health-storage-error">
          {error}
        </StatusAlert>
      )}
      {status && <p data-cy="matter-health-storage-text">{t(`fabric.storage.${status.storage}.text`)}</p>}
    </HealthCard>
  );
}
