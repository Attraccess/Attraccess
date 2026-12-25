// One device that joined: how far Zigbee2MQTT is with it, then its name.
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Input, Label, Spinner, TextField } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { renameDevice, type PairingDevice } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { ErrorAlert } from '../shared/ErrorAlert';

interface Props {
  device: PairingDevice;
  onSaved(deviceId: string): void;
  onAnother(): void;
}

export function JoinedDevice({ device, onSaved, onAnother }: Props) {
  const { t } = useZigbeeTranslations();
  // Null until somebody types: the suggestion improves once the model is known.
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? device.suggestedName;
  const save = useMutation({
    mutationFn: async () => {
      if (name.trim() !== device.name) await renameDevice(device.deviceId, name.trim());
    },
    onSuccess: () => onSaved(device.deviceId),
  });

  if (device.status === 'failed') {
    return (
      <StatusAlert status="danger" title={device.deviceId}>
        {t('pair.failed')}
      </StatusAlert>
    );
  }
  if (device.status !== 'ready') {
    return (
      <div className="zz:flex zz:flex-col zz:gap-1" data-cy="zigbee-joining">
        <p>✓ {t('pair.joined')}</p>
        <p className="zz:flex zz:items-center zz:gap-2 zz:text-muted">
          <Spinner size="sm" /> {t('pair.interviewing')}
        </p>
      </div>
    );
  }
  const model = [device.manufacturer, device.model].filter(Boolean).join(' ') || t('pair.unknownModel');
  return (
    <div className="zz:flex zz:flex-col zz:gap-3" data-cy="zigbee-joined">
      <div>
        <h3 className="zz:font-medium zz:wrap-anywhere">{t('pair.found', { model })}</h3>
        {device.description && <p className="zz:text-muted">{device.description}</p>}
      </div>
      <TextField value={name} onChange={setTyped} isRequired>
        <Label>{t('pair.name')}</Label>
        <Input autoComplete="off" data-cy="zigbee-new-name" />
      </TextField>
      <ErrorAlert error={save.error} />
      <div className="zz:flex zz:flex-wrap zz:gap-2">
        <Button isDisabled={!name.trim()} isPending={save.isPending} onPress={() => save.mutate()}>
          {t('pair.saveAndOpen')}
        </Button>
        <Button variant="secondary" onPress={onAnother}>
          {t('pair.another')}
        </Button>
      </div>
    </div>
  );
}
