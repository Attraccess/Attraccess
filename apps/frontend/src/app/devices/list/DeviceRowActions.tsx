import type { DeviceListItemDto } from '@attraccess/react-query-client';
import { TableRowActions } from '@attraccess/plugins-frontend-ui';
import { EyeIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { deviceName } from '../shared/deviceName';
import { devicePath, editDevicePath } from '../shared/devicePaths';
import { useDeleteDevice } from '../shared/useDeleteDevice';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { useListTranslations } from './useListTranslations';

/** Open and edit every device; delete the ones whose provider allows it. */
export function DeviceRowActions({ device }: Readonly<{ device: DeviceListItemDto }>) {
  const { t } = useListTranslations();
  const { t: tShared } = useSharedTranslations();
  const navigate = useNavigate();
  const { remove, confirmFor } = useDeleteDevice();
  const isThere = device.missing !== 'device_missing';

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
          isHidden: !isThere || device.missing !== null,
          onPress: () => navigate(editDevicePath(device.provider, device.id)),
          'data-cy': 'device-edit',
        },
        {
          key: 'delete',
          label: t('actions.delete'),
          icon: Trash2Icon,
          tone: 'danger',
          isHidden: !device.removable || device.missing !== null,
          onPress: () => remove(device),
          confirm: confirmFor(device),
          'data-cy': 'device-delete',
        },
      ]}
    />
  );
}
