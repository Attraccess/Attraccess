import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Form, Input, Label, TextField } from '@heroui/react';
import { CheckIcon } from 'lucide-react';
import { useState } from 'react';
import { blinkController } from '../api/client';
import { useWagoTranslations } from '../i18n';
import { ControllerPicture } from './ControllerPicture';
import { ScreenTitle } from './ScreenTitle';
import type { Login } from './SetupWizard';

interface ConfirmStepProps {
  login: Login & { mqttServerId?: number };
  model: string;
  /** The name given before, when this is another attempt. */
  initialName: string;
  starting: boolean;
  onStart: (name: string) => void;
  onBack: () => void;
}

/** The last look before the controller is erased: which one it is, and its name. */
export function ConfirmStep({ login, model, initialName, starting, onStart, onBack }: ConfirmStepProps) {
  const { t } = useWagoTranslations();
  const [name, setName] = useState(initialName);
  const [light, setLight] = useState<'idle' | 'pending' | 'blinking' | 'impossible'>('idle');

  async function blink() {
    setLight('pending');
    const { blinked } = await blinkController(login).catch(() => ({ blinked: false }));
    setLight(blinked ? 'blinking' : 'impossible');
  }

  return (
    <Form
      className="wg:flex wg:max-w-md wg:flex-col wg:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) onStart(name.trim());
      }}
    >
      <ScreenTitle>{t('setup.confirm.title')}</ScreenTitle>
      <div className="wg:flex wg:flex-col wg:items-center wg:gap-1">
        <ControllerPicture className="wg:size-40 wg:object-contain" />
        <span className="wg:font-semibold">{t('setup.confirm.model', { model })}</span>
        <span className="wg:flex wg:items-center wg:gap-1">
          <CheckIcon aria-hidden className="wg:size-4 wg:text-success" />
          {t('setup.confirm.ready')}
        </span>
        <Button variant="ghost" size="sm" isPending={light === 'pending'} onPress={() => void blink()}>
          {t('setup.confirm.blink')}
        </Button>
        <p role="status" className="wg:text-sm wg:text-muted">
          {light === 'pending' && t('setup.confirm.blinkPending')}
          {light === 'blinking' && t('setup.confirm.blinking')}
          {light === 'impossible' && t('setup.confirm.noBlink')}
        </p>
      </div>
      <TextField isRequired value={name} onChange={setName} maxLength={100}>
        <Label>{t('setup.confirm.name')}</Label>
        <Input />
      </TextField>
      <StatusAlert status="warning" title={t('setup.confirm.warningTitle')}>
        {t('setup.confirm.warning')}
      </StatusAlert>
      <div className="wg:flex wg:justify-end wg:gap-2">
        <Button variant="secondary" isDisabled={starting} onPress={onBack}>
          {t('setup.confirm.back')}
        </Button>
        <Button type="submit" variant="danger" isDisabled={!name.trim()} isPending={starting}>
          {t('setup.confirm.start')}
        </Button>
      </div>
    </Form>
  );
}
