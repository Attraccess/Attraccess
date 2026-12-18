import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { DeviceForm } from '../form/DeviceForm';
import { draftOf } from '../form/model/draftOf';
import { useFormTranslations } from '../form/useFormTranslations';
import { useDeviceKindDevice } from './useDeviceKindDevice';

interface DeviceDefinitionProps {
  kind: CustomDeviceProviderKey;
  deviceId: string;
  onSaved: () => void;
}

/** The grouped form of a saved HTTP or MQTT device. */
export function DeviceDefinition({ kind, deviceId, onSaved }: Readonly<DeviceDefinitionProps>) {
  const { t } = useFormTranslations();
  const { data: device, error, refetch } = useDeviceKindDevice(kind, deviceId);
  if (device) {
    // Saved: ask again, and the form starts over from what was stored (`updatedAt` is its key).
    const saved = () => {
      void refetch();
      onSaved();
    };
    return (
      <DeviceForm
        key={`${device.id}-${device.updatedAt}`}
        kind={kind}
        deviceId={device.id}
        initialDraft={draftOf({ ...device, kind, isSaved: true })}
        onSaved={saved}
      />
    );
  }
  return error ? <StatusAlert status="danger" title={t('loadError')} /> : <Spinner aria-label={t('loading')} />;
}
