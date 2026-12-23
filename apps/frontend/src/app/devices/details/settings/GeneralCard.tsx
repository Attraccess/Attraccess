import type { PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import { useDevicesRename, type ApiError } from '@attraccess/react-query-client';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Card, Input, Label, TextField } from '@heroui/react';
import { useEffect, useId, useRef, useState } from 'react';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorCode } from '../../../../utils/apiError';
import { deviceErrorText } from '../../shared/deviceErrorText';
import { useRefreshDevices } from '../../shared/useRefreshDevices';
import { useDetailsTranslations } from '../useDetailsTranslations';

interface GeneralCardProps {
  device: Pick<PluginDeviceDetails, 'provider' | 'id' | 'name' | 'renamable'>;
}

/** "General": the name of the device, when its provider lets it be renamed. */
export function GeneralCard({ device }: Readonly<GeneralCardProps>) {
  const { t, language } = useDetailsTranslations();
  const toast = useToastMessage();
  const refresh = useRefreshDevices();
  const [name, setName] = useState(device.name);
  const { mutateAsync, isPending } = useDevicesRename();
  // Why the last save failed. It stays until the name is edited or saved again.
  const [failure, setFailure] = useState<unknown>(null);
  const failureId = useId();
  // A device may take many seconds to refuse, and the user may have left the tab by then.
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  const reasonOf = (error: unknown) => deviceErrorText(error, t('settings.renameForbidden'), language);
  const isChanged = name.trim() !== '' && name.trim() !== device.name;

  const edit = (value: string) => {
    setName(value);
    setFailure(null);
  };

  const save = async () => {
    setFailure(null);
    try {
      await mutateAsync({ path: { provider: device.provider, deviceId: device.id }, body: { name: name.trim() } });
      toast.success({ title: t('settings.renamed') });
      void refresh();
    } catch (error) {
      if (isShown.current) setFailure(error);
      else toast.error({ title: t('settings.renameError'), description: reasonOf(error) });
      // The name may have reached the device after all, and the user is told to check it.
      if (getApiErrorCode(error as ApiError | Error) === 'timeout') void refresh();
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
              onChange={edit}
              maxLength={200}
              isDisabled={isPending}
              aria-describedby={failure === null ? undefined : failureId}
              data-cy="device-settings-name"
            >
              <Label>{t('settings.name')}</Label>
              <Input variant="secondary" autoComplete="off" />
            </TextField>
            {failure !== null && (
              <div id={failureId} role="alert" data-cy="device-settings-name-error">
                <StatusAlert status="danger" title={t('settings.renameError')}>
                  {/* A provider's message may hold a long unbroken word, such as a URL: it must not leave a phone screen. */}
                  <span className="wrap-anywhere">{reasonOf(failure)}</span>
                </StatusAlert>
              </div>
            )}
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
