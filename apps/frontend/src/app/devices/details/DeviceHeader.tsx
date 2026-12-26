import { useDevicesGetAll, type DeviceDetailsDto } from '@attraccess/react-query-client';
import { PageHeader } from '@attraccess/plugins-frontend-ui';
import { ArrowRightLeftIcon, Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { replaceMqttDevicePath, ZIGBEE_PROVIDER } from '../replace/replacePaths';
import { useReplaceTranslations } from '../replace/useReplaceTranslations';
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
  const { t: tReplace } = useReplaceTranslations();
  const isMqtt = device.provider === 'mqtt';
  const all = useDevicesGetAll({}, undefined, { enabled: isMqtt });
  const hasZigbee = all.data?.devices.some((entry) => entry.provider === ZIGBEE_PROVIDER) === true;

  return (
    <PageHeader
      title={deviceName(device, tShared)}
      subtitle={provider}
      icon={<AwaitedDeviceThumbnail picture={device.picture} size="md" />}
      backTo={DEVICES_PATH}
      actions={[
        {
          key: 'replace',
          label: tReplace('page.action'),
          icon: <ArrowRightLeftIcon className="size-4" />,
          variant: 'secondary',
          isHidden: !isMqtt || !hasZigbee,
          onPress: () => navigate(replaceMqttDevicePath(device.id)),
          dataCy: 'device-details-replace',
        },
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
