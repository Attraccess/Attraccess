import { TableRowActions } from '@attraccess/plugins-frontend-ui';
import {
  CpuIcon,
  InfoIcon,
  KeyRoundIcon,
  LockKeyholeIcon,
  RadioTowerIcon,
  RefreshCwIcon,
  Trash2Icon,
} from 'lucide-react';
import { needsAdminPassword, type ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';
import { DeleteDeviceMessage } from './DeleteDeviceMessage';
import { useAddressLabel } from './useAddressLabel';

/**
 * A protected device without a usable stored admin password offers only "Store admin password" and "Delete": every
 * other action needs the password. Storing it re-probes the device, so Re-probe is not needed there either.
 */
export function RowActions({
  device,
  isBusy,
  onInfo,
  onFirmware,
  onMqtt,
  onAuth,
  onStorePassword,
  onReprobe,
  onDelete,
}: {
  device: Pick<ShellyDevice, 'id' | 'hardwareId' | 'name' | 'ipAddress' | 'authState' | 'adminPasswordState'>;
  isBusy: boolean;
  onInfo: () => void;
  onFirmware: () => void;
  onMqtt: () => void;
  onAuth: () => void;
  onStorePassword: () => void;
  onReprobe: () => void;
  onDelete: () => Promise<unknown>;
}) {
  const { t } = useShellyTranslations();
  const addressLabel = useAddressLabel();
  const deviceId = device.id;
  const locked = needsAdminPassword(device);
  const deviceActions = [
    {
      key: 'info',
      label: t('devices.info'),
      icon: InfoIcon,
      onPress: onInfo,
      'data-cy': `shelly-device-info-${deviceId}`,
    },
    {
      key: 'firmware',
      label: t('devices.manageFirmware'),
      icon: CpuIcon,
      onPress: onFirmware,
      'data-cy': `shelly-device-firmware-${deviceId}`,
    },
    {
      key: 'mqtt',
      label: t('devices.mqtt'),
      icon: RadioTowerIcon,
      onPress: onMqtt,
      'data-cy': `shelly-device-mqtt-${deviceId}`,
    },
    {
      key: 'auth',
      label: t('devices.password'),
      icon: KeyRoundIcon,
      onPress: onAuth,
      'data-cy': `shelly-device-auth-${deviceId}`,
    },
    {
      key: 'reprobe',
      label: t('devices.reprobe'),
      icon: RefreshCwIcon,
      onPress: onReprobe,
      'data-cy': `shelly-device-reprobe-${deviceId}`,
    },
  ];
  const storePasswordAction = {
    key: 'storePassword',
    label: t('devices.storePassword'),
    icon: LockKeyholeIcon,
    onPress: onStorePassword,
    'data-cy': `shelly-device-store-password-${deviceId}`,
  };
  return (
    <TableRowActions
      itemName={device.name}
      isPending={isBusy}
      data-cy={`shelly-device-menu-${deviceId}`}
      actions={[
        ...(locked ? [storePasswordAction] : deviceActions),
        {
          key: 'delete',
          label: t('devices.delete'),
          icon: Trash2Icon,
          tone: 'danger',
          onPress: onDelete,
          'data-cy': `shelly-device-delete-${deviceId}`,
          confirm: {
            title: t('devices.delete'),
            message: (
              <DeleteDeviceMessage
                hardwareId={device.hardwareId}
                text={t('devices.deleteDescription', { name: device.name, address: addressLabel(device) })}
              />
            ),
            confirmLabel: t('common.delete'),
            cancelLabel: t('common.cancel'),
            'data-cy': 'shelly-delete-confirmation-modal',
            confirmDataCy: 'shelly-delete-confirm',
            cancelDataCy: 'shelly-delete-cancel',
          },
        },
      ]}
    />
  );
}
