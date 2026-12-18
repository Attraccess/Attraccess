import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { FabricSection } from '../fabric/FabricSection';
import { useFabricSetup } from '../fabric-setup/FabricSetupContext';
import { useMatterTranslations } from '../i18n';
import { useMatterConnection } from '../MatterConnectionContext';
import { useMatterPermissions } from '../permissions';
import { SettingsForm } from '../SettingsForm';
import { BatteryLevelsForm } from '../settings/BatteryLevelsForm';
import { DeploymentSettings } from '../settings/DeploymentSettings';
import { StatusCard } from '../StatusCard';

/**
 * Infrastructure: the connection status, the connection settings (manage, right after the status so a first-run
 * "enter the URL and token" hint is not buried) and the fabric section. Visible with `matter.devices.read`; the
 * settings and the fabric setup need `matter.devices.manage`. No secret is ever shown: the credential is write-only.
 * When the deployment provides the connection, the settings are shown read-only (DeploymentSettings).
 */
export function InfrastructureTab() {
  const { t } = useMatterTranslations();
  const permissions = useMatterPermissions();
  const { status, statusError, settings, settingsError, loading, save, remove } = useMatterConnection();
  const { adopt } = useFabricSetup();
  return (
    <div className="mt:flex mt:flex-col mt:gap-6" data-cy="matter-infrastructure-tab">
      {loading && <Spinner />}
      {statusError && !status && (
        <StatusAlert status="danger" title={t('status.loadError')} data-cy="matter-load-error">
          {statusError}
        </StatusAlert>
      )}
      {statusError && status && (
        // The last answer stays on the page: it must not pass as current while the API cannot be asked.
        <StatusAlert status="warning" title={t('status.outdated.title')} data-cy="matter-status-outdated">
          {t('status.outdated.text')}
        </StatusAlert>
      )}
      {status && (
        <StatusCard
          status={status}
          canManage={permissions.canManage}
          managedByDeployment={settings?.source === 'deployment'}
        />
      )}
      {settingsError && !settings && (
        <StatusAlert status="danger" title={t('form.loadError')} data-cy="matter-settings-load-error">
          {settingsError}
        </StatusAlert>
      )}
      {permissions.canManage && settings?.source === 'deployment' && (
        <DeploymentSettings settings={settings} explainSidecar={!status} />
      )}
      {permissions.canManage && settings && settings.source !== 'deployment' && (
        <SettingsForm settings={settings} onSave={save} onRemove={remove} explainSidecar={!status} />
      )}
      {permissions.canManage && <BatteryLevelsForm />}
      {permissions.canRead && <FabricSection onFabricChanged={adopt} />}
    </div>
  );
}
