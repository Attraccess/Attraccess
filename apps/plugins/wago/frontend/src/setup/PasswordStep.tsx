import { Button, PasswordInput, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Form, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useWagoTranslations } from '../i18n';
import { ScreenTitle } from './ScreenTitle';

interface PasswordStepProps {
  /** The name of the attempt before, so that only what was wrong has to be typed again. */
  initialUsername?: string;
  wrong: boolean;
  onSubmit: (username: string, password: string) => void;
  onBack: () => void;
}

/** Asked only when the factory login is refused. */
export function PasswordStep({ initialUsername = 'root', wrong, onSubmit, onBack }: PasswordStepProps) {
  const { t } = useWagoTranslations();
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  return (
    <Form
      className="wg:flex wg:max-w-sm wg:flex-col wg:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (username.trim() && password) onSubmit(username.trim(), password);
      }}
    >
      <div>
        <ScreenTitle>{t('setup.password.title')}</ScreenTitle>
        <p className="wg:text-muted">{t('setup.password.text')}</p>
      </div>
      {wrong && (
        <div role="alert">
          <StatusAlert status="danger" title={t('setup.password.wrong')} />
        </div>
      )}
      <TextField isRequired value={username} onChange={setUsername}>
        <Label>{t('setup.password.username')}</Label>
        <Input autoComplete="off" />
      </TextField>
      <PasswordInput
        label={t('setup.password.password')}
        value={password}
        onChange={setPassword}
        autoComplete="off"
        ignorePasswordManagers
        isRequired
      />
      <p className="wg:text-sm wg:text-muted">{t('setup.password.note')}</p>
      <div className="wg:flex wg:justify-end wg:gap-2">
        <Button variant="secondary" onPress={onBack}>
          {t('setup.password.back')}
        </Button>
        <Button type="submit" isDisabled={!username.trim() || !password}>
          {t('setup.password.continue')}
        </Button>
      </div>
    </Form>
  );
}
