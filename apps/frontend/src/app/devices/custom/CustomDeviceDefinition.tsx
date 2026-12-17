import { useCustomDevicesGetOneById } from '@attraccess/react-query-client';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { DeviceForm } from '../form/DeviceForm';
import { draftOf } from '../form/model/draftOf';
import { useFormTranslations } from '../form/useFormTranslations';

interface CustomDeviceDefinitionProps {
  deviceId: string;
  onSaved: () => void;
}

/** The grouped form of a saved self-defined device: General, Connection, States, Events and Actions. */
export function CustomDeviceDefinition({ deviceId, onSaved }: Readonly<CustomDeviceDefinitionProps>) {
  const { t } = useFormTranslations();
  // Nothing is kept for the next visit: the form must not start from what somebody else changed meanwhile.
  const {
    data: device,
    error,
    refetch,
  } = useCustomDevicesGetOneById({ path: { id: deviceId } }, undefined, {
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: (failures) => failures < 2,
  });
  if (device) {
    // Saved: ask again, and the form starts over from what was stored (`updatedAt` is its key).
    const saved = () => {
      void refetch();
      onSaved();
    };
    return (
      <DeviceForm
        key={`${device.id}-${device.updatedAt}`}
        deviceId={device.id}
        initialDraft={draftOf({ ...device, isSaved: true })}
        onSaved={saved}
      />
    );
  }
  return error ? <StatusAlert status="danger" title={t('loadError')} /> : <Spinner aria-label={t('loading')} />;
}
