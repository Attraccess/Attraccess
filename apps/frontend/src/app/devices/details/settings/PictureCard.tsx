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
import { useLayoutEffect, useRef } from 'react';
import { FocusAfterClose } from '../../../../components/FocusAfterClose';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { DeviceThumbnail } from '../../shared/DeviceThumbnail';
import { useAwaitedPicture } from '../../shared/useAwaitedPicture';
import { useRefreshDevices } from '../../shared/useRefreshDevices';
import { MAX_FILE_SIZE } from '../../../../components/imageUpload';
import { useDetailsTranslations } from '../useDetailsTranslations';

interface PictureCardProps {
  device: Pick<PluginDeviceDetails, 'provider' | 'id'>;
  picture: DeviceDetailsDto['picture'];
}

/** Where the shown picture comes from, as a translation key. */
function sourceKey({ device: { provider }, picture }: PictureCardProps): string {
  const source = picture.images[0]?.source;
  if (!source) return picture.pending ? 'pending' : 'none';
  return source === 'product' && provider === 'mqtt' ? 'zigbee2mqtt' : source;
}

/** "Picture": what stands for the device and where it comes from; an own picture can be uploaded for this device. */
export function PictureCard({ device, picture: known }: Readonly<PictureCardProps>) {
  const { t } = useDetailsTranslations();
  const toast = useToastMessage();
  const refresh = useRefreshDevices();
  const input = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const upload = useDevicesUploadPicture();
  const remove = useDevicesRemovePicture();
  const path = { provider: device.provider, deviceId: device.id };
  const picture = useAwaitedPicture(known) ?? known;
  const isOwn = picture.images[0]?.source === 'upload';

  // "Remove" goes away with the picture: keyboard focus that was on it stays in the card (see also `FocusAfterClose`).
  const isRemovedHere = useRef(false);
  useLayoutEffect(() => {
    if (isOwn || !isRemovedHere.current) return;
    isRemovedHere.current = false;
    if (document.activeElement === document.body) uploadButton.current?.focus();
  }, [isOwn]);

  /** The server names a refused file only by an error class, so the reason is told by the status. */
  const reason = (error: unknown) => {
    const { status } = error as ApiError;
    if (status === 413) return t('picture.tooLarge');
    if (status === 400) return t('picture.unusable');
    return getApiErrorMessage(error as ApiError | Error);
  };
  const failed = (title: string, error: unknown) => toast.error({ title, description: reason(error) });

  const save = async (file: File) => {
    if (file.size > MAX_FILE_SIZE) {
      toast.error({ title: t('picture.saveError'), description: t('picture.tooLarge') });
      return;
    }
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
      isRemovedHere.current = true;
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
      <Card.Content className="flex flex-row flex-wrap items-start gap-4">
        <DeviceThumbnail picture={picture} size="lg" />
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-2 text-sm">
          <p data-cy="device-picture-source">{t(`picture.source.${sourceKey({ device, picture })}`)}</p>
          <p className="text-muted">
            {isOwn ? t('picture.ownHint') : t('picture.hint')}{' '}
            {t('picture.formats', { maxSize: MAX_FILE_SIZE / 1024 / 1024 })}
          </p>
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
              ref={uploadButton}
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
                  message: (
                    <>
                      {t('picture.removeText')}
                      <FocusAfterClose target={() => uploadButton.current} />
                    </>
                  ),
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
