// Stores the admin password of a protected device. The server re-probes the device, checks the password against it
// and only then stores it (encrypted); every later device call uses it, so the admin enters it once.
import { Button, PasswordInput, StatusAlert, type TranslationMessage } from '@attraccess/plugins-frontend-ui';
import { Form } from '@heroui/react';
import { KeyRoundIcon } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';
import { storeAdminPassword, type ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';

export function StoreAdminPasswordForm({ device, onStored }: { device: ShellyDevice; onStored: () => void }) {
  const { t, tMessage } = useShellyTranslations();
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | TranslationMessage | null>(null);

  const submit = useCallback(async () => {
    if (submitting) return;
    if (!password.trim()) {
      setError({ key: 'storePassword.required' });
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await storeAdminPassword(device.id, password);
      setPassword('');
      onStored();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [device.id, onStored, password, submitting]);

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void submit();
    },
    [submit],
  );

  return (
    <Form onSubmit={onSubmit} className="sh:flex sh:flex-col sh:gap-4">
      <p className="sh:text-sm sh:text-muted">{t('storePassword.description')}</p>
      {device.adminPasswordState === 'rejected' && (
        <StatusAlert status="warning" data-cy="shelly-store-password-rejected">
          {t('storePassword.rejected')}
        </StatusAlert>
      )}
      <PasswordInput
        label={t('password.title')}
        value={password}
        onChange={setPassword}
        description={t('storePassword.fieldDescription')}
        isRequired
        autoComplete="new-password"
        data-cy="shelly-store-password"
      />
      {error && (
        <StatusAlert status="danger" title={t('storePassword.error')} data-cy="shelly-store-password-error">
          {tMessage(error)}
        </StatusAlert>
      )}
      <div className="sh:flex sh:justify-end">
        <Button
          variant="primary"
          isPending={submitting}
          onPress={() => void submit()}
          data-cy="shelly-store-password-submit"
        >
          <KeyRoundIcon className="sh:h-4 sh:w-4" /> {t('storePassword.save')}
        </Button>
      </div>
      <input type="submit" hidden />
    </Form>
  );
}
