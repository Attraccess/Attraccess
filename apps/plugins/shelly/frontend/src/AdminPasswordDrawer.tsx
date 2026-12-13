// Admin password drawer (ATT-498): set or change the admin password of a
// Shelly device via the plugin backend. The server authenticates with the stored
// password and stores the new one, so only the new password is asked for.
import { DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading, Form } from '@heroui/react';
import { KeyRoundIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { setAdminPassword, type ShellyDevice } from './api';
import { useShellyTranslations } from './i18n';
import { useAddressLabel } from './devices/useAddressLabel';
import {
  Button,
  PasswordInput,
  StandardDrawer,
  StatusAlert,
  TranslationMessage,
} from '@attraccess/plugins-frontend-ui';

export function AdminPasswordDrawer({
  device,
  onOpenChange,
  onSaved,
}: {
  device: ShellyDevice | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t, tMessage } = useShellyTranslations();
  const addressLabel = useAddressLabel();
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | TranslationMessage | null>(null);

  useEffect(() => {
    if (device) {
      setPassword('');
      setError(null);
    }
  }, [device]);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const submit = useCallback(async () => {
    if (!device) return;
    const nextPassword = password.trim();
    if (!nextPassword) {
      setError({ key: 'password.required' });
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await setAdminPassword(device.id, { password: nextPassword });
      onSaved();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [close, device, onSaved, password]);

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void submit();
    },
    [submit],
  );

  return (
    <StandardDrawer isOpen={!!device} onOpenChange={onOpenChange}>
      <DrawerHeader>
        <div className="sh:flex sh:w-full sh:items-start sh:justify-between sh:gap-3">
          <div className="sh:flex sh:min-w-0 sh:flex-col sh:gap-1">
            <div className="sh:flex sh:items-center sh:gap-2">
              <KeyRoundIcon className="sh:h-5 sh:w-5 sh:shrink-0 sh:text-accent-soft-foreground" />
              <DrawerHeading className="sh:text-lg sh:font-semibold">{t('password.title')}</DrawerHeading>
            </div>
            {device && (
              <p className="sh:text-sm sh:text-muted">
                {t('password.description', { name: device.name, address: addressLabel(device) })}
              </p>
            )}
          </div>
          <Button isIconOnly variant="ghost" aria-label={t('common.close')} onPress={close}>
            <XIcon size={16} />
          </Button>
        </div>
      </DrawerHeader>
      <DrawerBody>
        <Form onSubmit={onSubmit} className="sh:flex sh:flex-col sh:gap-4">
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
          <input type="submit" hidden />
        </Form>
      </DrawerBody>
      <DrawerFooter>
        <Button variant="secondary" onPress={close}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" isPending={submitting} onPress={() => void submit()} data-cy="shelly-auth-submit">
          <KeyRoundIcon className="sh:h-4 sh:w-4" /> {t('password.save')}
        </Button>
      </DrawerFooter>
    </StandardDrawer>
  );
}
