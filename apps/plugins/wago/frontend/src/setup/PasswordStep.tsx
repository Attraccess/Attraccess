import { Button, PasswordInput, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Form, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useWagoTranslations } from '../i18n';

interface PasswordStepProps {
  wrong: boolean;
  onSubmit: (username: string, password: string) => void;
  onBack: () => void;
}

/** Asked only when the factory login is refused. */
export function PasswordStep({ wrong, onSubmit, onBack }: PasswordStepProps) {
  const { t } = useWagoTranslations();
  const [username, setUsername] = useState('root');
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
        <h2 className="wg:text-lg wg:font-semibold">{t('setup.password.title')}</h2>
        <p className="wg:text-muted">{t('setup.password.text')}</p>
      </div>
      {wrong && <StatusAlert status="danger" title={t('setup.password.wrong')} />}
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
