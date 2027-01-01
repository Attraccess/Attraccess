import { Spinner } from '@heroui/react';
import { RotateCwIcon } from 'lucide-react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useListLicenseModules } from '@attraccess/react-query-client';
import { SettingsRow } from '../../components/SettingsRow';
import { LicenseModuleSwitch } from './LicenseModuleSwitch';
import en from './en.json';
import de from './de.json';

/** One switch per module the license grants. */
export function LicenseModules() {
  const { t } = useTranslations({ en, de });
  const { data: modules, isLoading, isError, isFetching, refetch } = useListLicenseModules();

  return (
    <SettingsRow stacked label={t('modules.label')} hint={t('modules.hint')} data-testid="license-modules">
      <div className="flex w-full min-w-0 flex-col gap-3">
        {isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Spinner size="sm" />
            {t('modules.loading')}
          </div>
        )}
        {isError && (
          <div className="flex flex-col items-start gap-2">
            <StatusAlert status="danger" title={t('modules.loadFailed')} />
            <Button size="sm" variant="secondary" isPending={isFetching} onPress={() => void refetch()}>
              <RotateCwIcon className="size-4" />
              {t('modules.retry')}
            </Button>
          </div>
        )}
        {modules?.length === 0 && <p className="text-sm text-muted">{t('modules.empty')}</p>}
        {modules?.map(({ module, enabled, restartsServer }) => (
          <LicenseModuleSwitch key={module} module={module} isEnabled={enabled} restartsServer={restartsServer} />
        ))}
      </div>
    </SettingsRow>
  );
}
