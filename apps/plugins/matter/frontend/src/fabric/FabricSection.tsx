import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import type { FabricStatus } from './api';
import { FabricStatusCard } from './FabricStatusCard';
import { UninstallWarning } from './UninstallWarning';
import { useFabricStatus } from './useFabricStatus';

/**
 * The fabric of the Matter plugin: what it is, how it is stored and what destroys it. Shown with
 * `matter.devices.read`; creating a fabric (the setup dialog) needs `matter.devices.manage`. The fabric is backed up
 * with the Attraccess database, so nothing about backups is done here.
 */
export function FabricSection({
  onFabricChanged,
}: Readonly<{
  /** Gets every fabric status this section loads: the page readiness follows without a poll of its own. */
  onFabricChanged?: (status: FabricStatus) => void;
}>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const status = useFabricStatus(true, onFabricChanged);
  return (
    <section className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-fabric-section">
      <h2 className="mt:text-lg mt:font-semibold">{t('fabric.title')}</h2>
      <UninstallWarning />
      <p className="mt:text-sm mt:text-muted" data-cy="matter-fabric-backup-hint">
        {t('fabric.backupHint')}
      </p>
      {status.loading && <Spinner aria-label={t('fabric.loading')} />}
      {!status.loading && status.error && (
        <StatusAlert status="danger" title={t('fabric.loadError')} data-cy="matter-fabric-error">
          {errorText(status.failure)}
        </StatusAlert>
      )}
      {status.data && <FabricStatusCard status={status.data} />}
    </section>
  );
}
