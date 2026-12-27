import { takesPinPhotos } from '@attraccess/application-models';
import { LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  type CompanionDevice,
  type CompanionPinPhotoSettingsDto,
  useRenameCompanionDevice,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import { deviceErrorText } from '../shared/deviceErrorText';
import { useCompanionTranslations } from './useCompanionTranslations';

interface PinPhotosSwitchProps {
  id: number;
  settings: CompanionPinPhotoSettingsDto;
  /** Whether the app may use the camera; null until it said so. */
  cameraAccess: CompanionDevice['cameraAccess'] | null;
  /** Asks for the stored choice again. */
  onSaved: () => void;
}

/** Whether this iPad takes photos after a wrong PIN, and what keeps it from doing so. */
export function PinPhotosSwitch({ id, settings, cameraAccess, onSaved }: Readonly<PinPhotosSwitchProps>) {
  const { t, language } = useCompanionTranslations();
  const toast = useToastMessage();
  const { mutateAsync, isPending } = useRenameCompanionDevice();
  const { allowed, recorded, chosen } = settings;

  const save = async (pinPhotos: boolean) => {
    try {
      await mutateAsync({ path: { id }, body: { pinPhotos } });
      toast.success({ title: t('photos.saved') });
      onSaved();
    } catch (error) {
      toast.error({
        title: t('photos.saveError'),
        description: deviceErrorText(error, t('settings.saveForbidden'), language),
      });
    }
  };

  return (
    <div className="flex flex-col gap-3" data-cy="companion-pin-photos">
      <LabeledSwitch isSelected={chosen === true} isDisabled={isPending} onChange={(isOn) => void save(isOn)}>
        <div>
          <p className="font-medium">{t('photos.label')}</p>
          <p className="mt-1 text-sm text-muted">{t('photos.hint')}</p>
          {chosen === null && <p className="mt-1 text-sm">{t('photos.notChosen')}</p>}
        </div>
      </LabeledSwitch>
      {!allowed && <StatusAlert status="warning">{t('photos.forbidden')}</StatusAlert>}
      {allowed && !recorded && <StatusAlert status="warning">{t('photos.notRecorded')}</StatusAlert>}
      {takesPinPhotos(settings) && cameraAccess && cameraAccess !== 'allowed' && (
        <StatusAlert status="warning">{t(`photos.camera.${cameraAccess}`)}</StatusAlert>
      )}
    </div>
  );
}
