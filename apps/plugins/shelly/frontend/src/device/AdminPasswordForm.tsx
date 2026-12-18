// Sets or changes the admin password of a Shelly device via the plugin backend (ATT-498). The server authenticates with
// the stored password and stores the new one, so only the new password is asked for.
import { Button, PasswordInput, StatusAlert, type TranslationMessage } from '@attraccess/plugins-frontend-ui';
import { Form } from '@heroui/react';
import { KeyRoundIcon } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';
import { setAdminPassword, type ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';

export function AdminPasswordForm({ device, onSaved }: { device: ShellyDevice; onSaved: () => void }) {
  const { t, tMessage } = useShellyTranslations();
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | TranslationMessage | null>(null);

  const submit = useCallback(async () => {
    const nextPassword = password.trim();
    if (!nextPassword) {
      setError({ key: 'password.required' });
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await setAdminPassword(device.id, { password: nextPassword });
      setPassword('');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [device.id, onSaved, password]);

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void submit();
    },
    [submit],
  );

  return (
    <Form onSubmit={onSubmit} className="sh:flex sh:flex-col sh:gap-4">
      <p className="sh:text-sm sh:text-muted">{t('password.description')}</p>
      <PasswordInput
        label={t('password.new')}
        value={password}
        onChange={setPassword}
        description={t('password.newDescription')}
        isRequired
        autoComplete="new-password"
        data-cy="shelly-auth-password"
      />
      {error && (
        <StatusAlert status="danger" title={t('password.error')} data-cy="shelly-auth-error">
          {tMessage(error)}
        </StatusAlert>
      )}
      <div className="sh:flex sh:justify-end">
        <Button variant="primary" isPending={submitting} onPress={() => void submit()} data-cy="shelly-auth-submit">
          <KeyRoundIcon className="sh:h-4 sh:w-4" /> {t('password.save')}
        </Button>
      </div>
      <input type="submit" hidden />
    </Form>
  );
}
