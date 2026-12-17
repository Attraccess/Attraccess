// Keeps revision history and rollback accessible outside the live panel.
// FEATURE: WAGO controller history retains existing revision and rollback protections.
import { ConfigurationRevisions } from '../configuration/ConfigurationRevisions';
import { readMetadata } from '../configuration/model';
import { useDraftQuery } from '../api/queries';
import { useWagoTranslations } from '../i18n';

/** The History tab of a controller. `deviceId` is the ID of the controller. */
export function ControllerHistory({ deviceId }: { deviceId: string }) {
  const { t } = useWagoTranslations();
  const id = Number(deviceId);
  if (!Number.isSafeInteger(id) || id < 1) return <p role="alert">{t('configuration.invalidController')}</p>;
  return <ControllerRevisions key={id} controllerId={id} />;
}

function ControllerRevisions({ controllerId }: { controllerId: number }) {
  const draft = useDraftQuery(controllerId);
  return (
    <ConfigurationRevisions
      controllerId={controllerId}
      metadata={readMetadata(draft.data?.presetProvenance ?? null)}
      disabled={!draft.isSuccess}
    />
  );
}
