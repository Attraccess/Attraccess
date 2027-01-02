import { StatusAlert, useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { useGetCompanionDevice } from '@attraccess/react-query-client';
import { Spinner } from '@heroui/react';
import { AutoLogoffForm } from './AutoLogoffForm';
import { CompanionVersion } from './CompanionVersion';
import { isIpad } from './isIpad';
import { PinPhotosSwitch } from './PinPhotosSwitch';
import { useCompanionTranslations } from './useCompanionTranslations';

const REFRESH_MS = 30_000;

interface CompanionSettingsProps {
  deviceId: string;
  onSaved: () => void;
}

/** What only a Companion PC or iPad has: the app on it, and the automatic sign-out of its lock screen. */
export function CompanionSettings({ deviceId, onSaved }: Readonly<CompanionSettingsProps>) {
  const { t } = useCompanionTranslations();
  const formatDateTime = useDateTimeFormatter();
  const id = Number(deviceId);
  const {
    data: pc,
    isError,
    refetch,
  } = useGetCompanionDevice({ path: { id } }, undefined, { refetchInterval: REFRESH_MS });

  if (!pc) {
    return isError ? (
      <StatusAlert status="danger" title={t('settings.loadError')} />
    ) : (
      <Spinner aria-label={t('settings.loading')} />
    );
  }
  const saved = () => {
    void refetch();
    onSaved();
  };
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[fit-content(60%)_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">{t('settings.version')}</dt>
        <dd>
          {isIpad(pc) ? (
            pc.appVersion || t('settings.versionUnknown')
          ) : (
            <CompanionVersion version={pc.appVersion ?? null} />
          )}
        </dd>
        <dt className="text-muted">{t('settings.lastConnection')}</dt>
        <dd>{formatDateTime(pc.lastConnection)}</dd>
      </dl>
      <AutoLogoffForm id={id} saved={pc.autoLogoffSeconds} onSaved={saved} />
      {pc.pinPhotoSettings && (
        <PinPhotosSwitch id={id} settings={pc.pinPhotoSettings} cameraAccess={pc.cameraAccess} onSaved={saved} />
      )}
    </div>
  );
}
