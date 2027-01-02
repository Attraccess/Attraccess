import { useState } from 'react';
import { Button, FieldError, Heading, Input, Label, Switch, TextField } from '@heroui/react';
import type { CompanionSettings } from '../types';
import { t } from '../translate';

interface Props {
  settings: CompanionSettings;
  onSave: (s: CompanionSettings) => void;
  onBack: () => void;
}

export function SettingsStep({ settings, onSave, onBack }: Props) {
  const [idleTimeout, setIdleTimeout] = useState(String(settings.idleTimeoutMinutes));
  const [foregroundApp, setForegroundApp] = useState(settings.foregroundApp ?? true);
  const [usbDevices, setUsbDevices] = useState(settings.usbDevices ?? true);
  const [error, setError] = useState('');

  function handleSave() {
    const val = parseInt(idleTimeout, 10);
    if (isNaN(val) || val < 0) {
      setError(t('settings.idleTimeoutError'));
      return;
    }
    setError('');
    onSave({ ...settings, idleTimeoutMinutes: val, foregroundApp, usbDevices });
  }

  return (
    <>
      <div>
        <Heading>{t('settings.title')}</Heading>
        <p className="text-sm leading-5 text-muted">{t('settings.description')}</p>
      </div>
      <TextField value={idleTimeout} onChange={setIdleTimeout} type="number" isInvalid={!!error} fullWidth>
        <Label>{t('settings.idleTimeout')}</Label>
        <Input placeholder="15" />
        <FieldError>{error}</FieldError>
      </TextField>
      <Switch isSelected={foregroundApp} onChange={setForegroundApp}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          {t('settings.foregroundApp')}
        </Switch.Content>
      </Switch>
      <Switch isSelected={usbDevices} onChange={setUsbDevices}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          {t('settings.usbDevices')}
        </Switch.Content>
      </Switch>
      <Button variant="primary" fullWidth onPress={handleSave}>
        {t('settings.save')}
      </Button>
      <Button variant="secondary" fullWidth onPress={onBack}>
        {t('settings.back')}
      </Button>
    </>
  );
}
