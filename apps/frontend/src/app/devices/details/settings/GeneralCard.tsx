import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import { useDevicesRename, type ApiError } from '@attraccess/react-query-client';
import { Button } from '@attraccess/plugins-frontend-ui';
import { Card, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { useRefreshDevices } from '../../shared/useRefreshDevices';
import { useDetailsTranslations } from '../useDetailsTranslations';

interface GeneralCardProps {
  device: Pick<PluginDeviceDetails, 'provider' | 'id' | 'name' | 'renamable'>;
}

/** "General": the name of the device, when its provider lets it be renamed. */
export function GeneralCard({ device }: Readonly<GeneralCardProps>) {
  const { t } = useDetailsTranslations();
  const toast = useToastMessage();
  const refresh = useRefreshDevices();
  const [name, setName] = useState(device.name);
  const { mutateAsync, isPending } = useDevicesRename();
  const isChanged = name.trim() !== '' && name.trim() !== device.name;

  const save = async () => {
    try {
      await mutateAsync({ path: { provider: device.provider, deviceId: device.id }, body: { name: name.trim() } });
      toast.success({ title: t('settings.renamed') });
      void refresh();
    } catch (error) {
      toast.error({ title: t('settings.renameError'), description: getApiErrorMessage(error as ApiError | Error) });
    }
  };

  return (
    <Card data-cy="device-settings-general">
      <Card.Header>
        <Card.Title className="text-base" render={({ children, ...props }) => <h2 {...props}>{children}</h2>}>
          {t('settings.general')}
        </Card.Title>
      </Card.Header>
      <Card.Content className="flex flex-col gap-4">
        {device.renamable ? (
          <>
            <TextField
              variant="secondary"
              value={name}
              onChange={setName}
              maxLength={200}
              data-cy="device-settings-name"
            >
              <Label>{t('settings.name')}</Label>
              <Input variant="secondary" autoComplete="off" />
            </TextField>
            <Button
              variant="primary"
              className="self-end"
              isDisabled={!isChanged}
              isPending={isPending}
              onPress={() => void save()}
              data-cy="device-settings-name-save"
            >
              {t('settings.save')}
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">{t('settings.fixedName')}</p>
        )}
      </Card.Content>
    </Card>
  );
}
