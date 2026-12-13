import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import { useCustomDevicesGetOneById } from '@attraccess/react-query-client';
import { PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useParams } from 'react-router-dom';
import { isNotFoundError } from '../../../api/isNotFoundError';
import { devicePath, DEVICES_PATH } from '../shared/devicePaths';
import { DeviceForm } from './DeviceForm';
import { draftOf } from './model/draftOf';
import { useFormTranslations } from './useFormTranslations';

export function EditDevicePage() {
  const { t } = useFormTranslations();
  const { deviceId = '' } = useParams<{ deviceId: string }>();
  // Nothing is kept for the next visit: the form must not start from what somebody else changed meanwhile.
  const { data: device, error } = useCustomDevicesGetOneById({ path: { id: deviceId } }, undefined, {
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: (failures, failure) => !isNotFoundError(failure) && failures < 2,
  });

  if (device) {
    return (
      <DeviceForm
        key={device.id}
        deviceId={device.id}
        initialDraft={draftOf({ ...device, isSaved: true })}
        backTo={devicePath({ provider: CUSTOM_DEVICE_PROVIDER, id: device.id })}
      />
    );
  }
  return (
    <div>
      <PageHeader title={t('editFallbackTitle')} backTo={DEVICES_PATH} />
      {error ? (
        <StatusAlert status="danger" title={t(isNotFoundError(error) ? 'notFound' : 'loadError')} />
      ) : (
        <Spinner aria-label={t('loading')} />
      )}
    </div>
  );
}
