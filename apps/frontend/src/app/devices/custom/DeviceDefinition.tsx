import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { Fragment, type ReactNode } from 'react';
import { useFormTranslations } from '../form/useFormTranslations';

interface SavedDevice {
  id: string;
  updatedAt: string;
}

interface DeviceDefinitionProps<Device extends SavedDevice> {
  /** The saved device as its kind's route gave it. */
  query: { data?: Device; error?: unknown; refetch: () => unknown };
  onSaved: () => void;
  /** The form of the kind; `onSaved` asks for the device again. */
  children: (device: Device, onSaved: () => void) => ReactNode;
}

/** Loads a saved HTTP or MQTT device for its form; the form starts over from what was stored after each save. */
export function DeviceDefinition<Device extends SavedDevice>(props: Readonly<DeviceDefinitionProps<Device>>) {
  const { query, onSaved, children } = props;
  const { t } = useFormTranslations();
  const { data: device, error, refetch } = query;
  if (device) {
    const saved = () => {
      void refetch();
      onSaved();
    };
    // `updatedAt` is the key: after a save the form starts over from what was stored.
    return <Fragment key={`${device.id}-${device.updatedAt}`}>{children(device, saved)}</Fragment>;
  }
  return error ? <StatusAlert status="danger" title={t('loadError')} /> : <Spinner aria-label={t('loading')} />;
}
