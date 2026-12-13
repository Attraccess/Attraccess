import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { PageHeader } from '@attraccess/plugins-frontend-ui';
import { PencilIcon, Settings2Icon, Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { deviceName } from '../shared/deviceName';
import { DEVICES_PATH, editDevicePath } from '../shared/devicePaths';
import { DeviceTypeIcon } from '../shared/DeviceTypeIcon';
import { useDeleteDevice } from '../shared/useDeleteDevice';
import { useOpenableLink } from '../shared/useOpenableLink';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { useDetailsTranslations } from './useDetailsTranslations';

export function DeviceHeader({ device }: Readonly<{ device: DeviceDetailsDto }>) {
  const { t } = useDetailsTranslations();
  const { t: tShared } = useSharedTranslations();
  const navigate = useNavigate();
  const { remove, confirmFor } = useDeleteDevice();
  const link = useOpenableLink()(device.link);
  const isEditable = device.custom && device.missing !== 'device_missing';
  const { providerName: provider, model } = device;

  return (
    <PageHeader
      title={deviceName(device, tShared)}
      subtitle={t(model ? 'subtitleWithModel' : 'subtitle', { provider, model, type: tShared(`types.${device.type}`) })}
      icon={<DeviceTypeIcon type={device.type} className="size-6" />}
      backTo={DEVICES_PATH}
      actions={[
        {
          key: 'edit',
          label: t('edit'),
          icon: <PencilIcon className="size-4" />,
          variant: 'primary',
          isHidden: !isEditable,
          onPress: () => navigate(editDevicePath(device.id)),
          dataCy: 'device-details-edit',
        },
        {
          key: 'set-up',
          label: t('setUp', { provider }),
          icon: <Settings2Icon className="size-4" />,
          variant: 'secondary',
          isHidden: link === null,
          onPress: () => navigate(link ?? ''),
          dataCy: 'device-details-set-up',
        },
        {
          key: 'delete',
          label: t('delete'),
          icon: <Trash2Icon className="size-4" />,
          variant: 'destructive',
          isHidden: !isEditable,
          onPress: async () => {
            await remove(device.id);
            navigate(DEVICES_PATH);
          },
          confirm: confirmFor(device),
          dataCy: 'device-details-delete',
        },
      ]}
    />
  );
}
