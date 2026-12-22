import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import {
  useDevicesRemovePicture,
  useDevicesUploadPicture,
  type ApiError,
  type DeviceDetailsDto,
} from '@attraccess/react-query-client';
import { Button, ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { Trash2Icon, UploadIcon } from 'lucide-react';
import { useRef } from 'react';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { DeviceThumbnail } from '../../shared/DeviceThumbnail';
import { useRefreshDevices } from '../../shared/useRefreshDevices';
import { useDetailsTranslations } from '../useDetailsTranslations';

interface PictureCardProps {
  device: Pick<PluginDeviceDetails, 'provider' | 'id'> & Partial<Pick<DeviceDetailsDto, 'picture'>>;
}

/** Where the shown picture comes from, as a translation key. */
function sourceKey({ provider, picture }: PictureCardProps['device']): string {
  const source = picture?.images[0]?.source;
  if (!source) return picture?.pending ? 'pending' : 'none';
  return source === 'product' && provider === 'mqtt' ? 'zigbee2mqtt' : source;
}

/** "Picture": what stands for the device and where it comes from; an own picture can be uploaded for this device. */
export function PictureCard({ device }: Readonly<PictureCardProps>) {
  const { t } = useDetailsTranslations();
  const toast = useToastMessage();
  const refresh = useRefreshDevices();
  const input = useRef<HTMLInputElement>(null);
  const upload = useDevicesUploadPicture();
  const remove = useDevicesRemovePicture();
  const path = { provider: device.provider, deviceId: device.id };
  const isOwn = device.picture?.images[0]?.source === 'upload';

  const failed = (title: string, error: unknown) =>
    toast.error({ title, description: getApiErrorMessage(error as ApiError | Error) });

  const save = async (file: File) => {
    try {
      await upload.mutateAsync({ path, body: { file } });
      toast.success({ title: t('picture.saved') });
      void refresh();
    } catch (error) {
      failed(t('picture.saveError'), error);
    }
  };

  const removeOwn = async () => {
    try {
      await remove.mutateAsync({ path });
      toast.success({ title: t('picture.removed') });
      void refresh();
    } catch (error) {
      failed(t('picture.removeError'), error);
      // Keeps the confirmation open.
      throw error;
    }
  };

  return (
    <Card data-cy="device-settings-picture">
      <Card.Header>
        <Card.Title className="text-base" render={({ children, ...props }) => <h2 {...props}>{children}</h2>}>
          {t('picture.title')}
        </Card.Title>
      </Card.Header>
      <Card.Content className="flex flex-wrap items-start gap-4">
        <DeviceThumbnail picture={device.picture} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
          <p data-cy="device-picture-source">{t(`picture.source.${sourceKey(device)}`)}</p>
          <p className="text-muted">{isOwn ? t('picture.ownHint') : t('picture.hint')}</p>
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              data-cy="device-picture-file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                // The same file can be chosen again.
                event.target.value = '';
                if (file) void save(file);
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              isPending={upload.isPending}
              onPress={() => input.current?.click()}
              data-cy="device-picture-upload"
            >
              <UploadIcon className="size-4" />
              {isOwn ? t('picture.replace') : t('picture.upload')}
            </Button>
            {isOwn && (
              <ConfirmableButton
                label={t('picture.remove')}
                icon={<Trash2Icon className="size-4" />}
                status="error"
                isPending={remove.isPending}
                onConfirm={removeOwn}
                confirm={{
                  title: t('picture.removeTitle'),
                  message: t('picture.removeText'),
                  confirmLabel: t('picture.remove'),
                  'data-cy': 'device-picture-remove-dialog',
                  confirmDataCy: 'device-picture-remove-confirm',
                }}
                buttonProps={{ size: 'sm', variant: 'ghost' }}
                data-cy="device-picture-remove"
              />
            )}
          </div>
        </div>
      </Card.Content>
    </Card>
  );
}
