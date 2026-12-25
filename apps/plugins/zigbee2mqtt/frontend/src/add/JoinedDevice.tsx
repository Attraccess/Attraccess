// One device that joined: how far Zigbee2MQTT is with it, then its name.
import { Button, ErrorAlert, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Card, Input, Label, Spinner, TextField } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { renameDevice, type PairingDevice } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { modelNameOf } from './modelNameOf';

/** What follows once the name is saved. */
type Next = 'done' | 'another';

interface Props {
  device: PairingDevice;
  /** No other device waits for a name: saving leaves the page for this one. */
  opensWhenSaved: boolean;
  onSaved(): void;
  /** The name is saved, and another device is to be paired. */
  onAnother(): void;
}

export function JoinedDevice({ device, opensWhenSaved, onSaved, onAnother }: Props) {
  const { t, language } = useZigbeeTranslations();
  // Null until somebody types: the suggestion improves once the model is known.
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? device.suggestedName;
  const save = useMutation({
    mutationFn: async (_next: Next) => {
      if (name.trim() !== device.name) await renameDevice(device.deviceId, name.trim());
    },
    onSuccess: (_, next) => (next === 'another' ? onAnother() : onSaved()),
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
          <Card.Title>
            <span aria-hidden>✓ </span>
            {t('pair.joined')}
          </Card.Title>
          {address}
        </Card.Header>
        <Card.Content>
          <p className="zz:flex zz:items-center zz:gap-2 zz:text-muted">
            <Spinner size="sm" aria-hidden /> {t('pair.interviewing')}
          </p>
        </Card.Content>
      </Card>
    );
  }
  const button = (next: Next, label: string) => (
    <Button
      variant={next === 'done' ? 'primary' : 'secondary'}
      isDisabled={!name.trim() || (save.isPending && save.variables !== next)}
      isPending={save.isPending && save.variables === next}
      onPress={() => save.mutate(next)}
    >
      {label}
    </Button>
  );
  return (
    <Card data-cy="zigbee-joined">
      <Card.Header>
        <Card.Title className="zz:wrap-anywhere">
          {t('pair.found', { model: modelNameOf(device) ?? t('pair.unknownModel') })}
        </Card.Title>
        {device.description && <Card.Description>{device.description}</Card.Description>}
        {device.abilities.length > 0 && (
          <Card.Description className="zz:wrap-anywhere">
            {t('pair.abilities', { abilities: device.abilities.map((ability) => ability[language]).join(', ') })}
          </Card.Description>
        )}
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
        {button('done', opensWhenSaved ? t('pair.saveAndOpen') : t('common.save'))}
        {button('another', t('pair.another'))}
      </Card.Footer>
    </Card>
  );
}
