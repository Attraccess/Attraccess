// One device that joined: how far Zigbee2MQTT is with it, then its name.
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Card, Input, Label, Spinner, TextField } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { renameDevice, type PairingDevice } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { ErrorAlert } from '../shared/ErrorAlert';

interface Props {
  device: PairingDevice;
  /** No other device waits for a name: saving leaves the page for this one. */
  opensWhenSaved: boolean;
  onSaved(): void;
  onAnother(): void;
}

export function JoinedDevice({ device, opensWhenSaved, onSaved, onAnother }: Props) {
  const { t } = useZigbeeTranslations();
  // Null until somebody types: the suggestion improves once the model is known.
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? device.suggestedName;
  const save = useMutation({
    mutationFn: async () => {
      if (name.trim() !== device.name) await renameDevice(device.deviceId, name.trim());
    },
    onSuccess: onSaved,
  });
  // Several devices of one model can only be told apart by it.
  const address = (
    <Card.Description className="zz:wrap-anywhere">
      {t('device.address')}: {device.deviceId}
    </Card.Description>
  );

  if (device.status === 'failed') {
    return (
      <StatusAlert status="danger" title={device.deviceId}>
        {t('pair.failed')}
      </StatusAlert>
    );
  }
  if (device.status !== 'ready') {
    return (
      <Card data-cy="zigbee-joining">
        <Card.Header>
          <Card.Title>✓ {t('pair.joined')}</Card.Title>
          {address}
        </Card.Header>
        <Card.Content>
          <p className="zz:flex zz:items-center zz:gap-2 zz:text-muted">
            <Spinner size="sm" /> {t('pair.interviewing')}
          </p>
        </Card.Content>
      </Card>
    );
  }
  const model = [device.manufacturer, device.model].filter(Boolean).join(' ') || t('pair.unknownModel');
  return (
    <Card data-cy="zigbee-joined">
      <Card.Header>
        <Card.Title className="zz:wrap-anywhere">{t('pair.found', { model })}</Card.Title>
        {device.description && <Card.Description>{device.description}</Card.Description>}
        {address}
      </Card.Header>
      <Card.Content className="zz:flex zz:flex-col zz:gap-3">
        <TextField variant="secondary" value={name} onChange={setTyped} isRequired>
          <Label>{t('pair.name')}</Label>
          <Input variant="secondary" autoComplete="off" data-cy="zigbee-new-name" />
        </TextField>
        <ErrorAlert error={save.error} />
      </Card.Content>
      <Card.Footer className="zz:flex zz:flex-wrap zz:gap-2">
        <Button isDisabled={!name.trim()} isPending={save.isPending} onPress={() => save.mutate()}>
          {opensWhenSaved ? t('pair.saveAndOpen') : t('common.save')}
        </Button>
        <Button variant="secondary" onPress={onAnother}>
          {t('pair.another')}
        </Button>
      </Card.Footer>
    </Card>
  );
}
