import { useQueryClient } from '@tanstack/react-query';
import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  UseGetDevicePictureSettingsKeyFn,
  useGetDevicePictureSettings,
  useUpdateDevicePictureSettings,
} from '@attraccess/react-query-client';
import { SettingsRow } from '../../components/SettingsRow';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import en from './en.json';
import de from './de.json';

/** Whether product pictures of devices are downloaded. Saved as soon as it is switched. */
export function DevicePictures() {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { data, isError } = useGetDevicePictureSettings();
  const { mutate, isPending } = useUpdateDevicePictureSettings(undefined, {
    onSuccess: (saved) => {
      queryClient.setQueryData(UseGetDevicePictureSettingsKeyFn(), saved);
      toast.success({ title: t('success.title'), description: t('success.description') });
    },
    onError: (error) =>
      toast.error({ title: t('devicePictures.saveError'), description: getApiErrorMessage(error as ApiError) }),
  });

  return (
    <SettingsRow
      stacked
      hintId="device-pictures-hint"
      label={t('devicePictures.label')}
      hint={t(isError ? 'devicePictures.loadFailed' : 'devicePictures.hint')}
    >
      {/* Not before it is known: a switch that shows "off" meanwhile would be wrong. */}
      {data && (
        <LabeledSwitch
          aria-describedby="device-pictures-hint"
          isSelected={data.downloadProductPictures}
          // Read-only while saving: a disabled switch would drop the keyboard focus.
          isReadOnly={isPending}
          onChange={(downloadProductPictures) => mutate({ body: { downloadProductPictures } })}
          data-cy="settings-download-product-pictures"
        >
          {t('devicePictures.switch')}
        </LabeledSwitch>
      )}
    </SettingsRow>
  );
}
