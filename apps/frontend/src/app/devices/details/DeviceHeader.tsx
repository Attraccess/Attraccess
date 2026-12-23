import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { PageHeader } from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { deviceName } from '../shared/deviceName';
import { DEVICES_PATH } from '../shared/devicePaths';
import { AwaitedDeviceThumbnail } from '../shared/AwaitedDeviceThumbnail';
import { useDeleteDevice } from '../shared/useDeleteDevice';
import { useProviderName } from '../shared/useProviderName';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { useDetailsTranslations } from './useDetailsTranslations';

export function DeviceHeader({ device }: Readonly<{ device: DeviceDetailsDto }>) {
  const { t } = useDetailsTranslations();
  const { t: tShared } = useSharedTranslations();
  const navigate = useNavigate();
  const { remove, confirmFor } = useDeleteDevice();
  const provider = useProviderName()(device);

  return (
    <PageHeader
      title={deviceName(device, tShared)}
      subtitle={provider}
      icon={<AwaitedDeviceThumbnail picture={device.picture} size="md" />}
      backTo={DEVICES_PATH}
      actions={[
        {
          key: 'delete',
          label: t('delete'),
          icon: <Trash2Icon className="size-4" />,
          variant: 'destructive',
          isHidden: !device.removable || device.missing !== null,
          onPress: async () => {
            await remove(device);
            navigate(DEVICES_PATH);
          },
          confirm: confirmFor(device),
          dataCy: 'device-details-delete',
        },
      ]}
    />
  );
}
