import type { DeviceListItemDto } from '@attraccess/react-query-client';
import { TableRowActions } from '@attraccess/plugins-frontend-ui';
import { EyeIcon, PencilIcon, Settings2Icon, Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { deviceName } from '../shared/deviceName';
import { devicePath, editDevicePath } from '../shared/devicePaths';
import { useDeleteDevice } from '../shared/useDeleteDevice';
import { useOpenableLink } from '../shared/useOpenableLink';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { useListTranslations } from './useListTranslations';

/** Self-defined devices are changed here; every other device where its plugin sets it up. */
export function DeviceRowActions({ device }: Readonly<{ device: DeviceListItemDto }>) {
  const { t } = useListTranslations();
  const { t: tShared } = useSharedTranslations();
  const navigate = useNavigate();
  const { remove, confirmFor } = useDeleteDevice();
  const openableLink = useOpenableLink();
  const link = openableLink(device.link);
  const isEditable = device.custom && device.missing !== 'device_missing';

  return (
    <TableRowActions
      itemName={deviceName(device, tShared)}
      data-cy={`device-actions-${device.id}`}
      actions={[
        { key: 'open', label: t('actions.open'), icon: EyeIcon, onPress: () => navigate(devicePath(device)) },
        {
          key: 'edit',
          label: t('actions.edit'),
          icon: PencilIcon,
          isHidden: !isEditable,
          onPress: () => navigate(editDevicePath(device.id)),
          'data-cy': 'device-edit',
        },
        {
          key: 'set-up',
          label: t('actions.setUp', { provider: device.providerName }),
          icon: Settings2Icon,
          isHidden: link === null,
          onPress: () => navigate(link ?? ''),
          'data-cy': 'device-set-up',
        },
        {
          key: 'delete',
          label: t('actions.delete'),
          icon: Trash2Icon,
          tone: 'danger',
          isHidden: !isEditable,
          onPress: () => remove(device.id),
          confirm: confirmFor(device),
          'data-cy': 'device-delete',
        },
      ]}
    />
  );
}
