import { useGetCompanionVersions } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { useAuth } from '../../../hooks/useAuth';
import { isOutdatedVersion } from './isOutdatedVersion';
import { useCompanionTranslations } from './useCompanionTranslations';

/** The app version of a PC, and whether the server has a newer one, for those who may ask the server for it. */
export function CompanionVersion({ version }: Readonly<{ version: string | null }>) {
  const { t } = useCompanionTranslations();
  const { hasPermission } = useAuth();
  const { data: latest } = useGetCompanionVersions({}, undefined, { enabled: hasPermission('system.settings.manage') });
  return (
    <span className="flex flex-wrap items-center gap-2">
      {/* The app may also report an empty version. */}
      {version || t('settings.versionUnknown')}
      {isOutdatedVersion(version, latest?.version) && (
        <Chip color="warning" size="sm" data-cy="companion-update-available">
          {t('updateAvailable')}
        </Chip>
      )}
    </span>
  );
}
