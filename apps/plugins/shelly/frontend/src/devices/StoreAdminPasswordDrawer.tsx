// Stores the admin password of a protected device. The server re-probes the device, checks the password against it
// and only then stores it (encrypted); every later device call uses it, so the admin enters it once.
import {
  Button,
  PasswordInput,
  StandardDrawer,
  StatusAlert,
  type TranslationMessage,
} from '@attraccess/plugins-frontend-ui';
import { DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading, Form } from '@heroui/react';
import { KeyRoundIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { storeAdminPassword, type ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';
import { useAddressLabel } from './useAddressLabel';

export function StoreAdminPasswordDrawer({
  device,
  onOpenChange,
  onStored,
}: {
  device: ShellyDevice | null;
  onOpenChange: (open: boolean) => void;
  onStored: () => void;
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
    if (!device || submitting) return;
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
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [close, device, onStored, password, submitting]);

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
              <DrawerHeading className="sh:text-lg sh:font-semibold">{t('storePassword.title')}</DrawerHeading>
            </div>
            {device && (
              <p className="sh:text-sm sh:text-muted">
                {t('storePassword.description', { name: device.name, address: addressLabel(device) })}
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
          {device?.adminPasswordState === 'rejected' && (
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
          <input type="submit" hidden />
        </Form>
      </DrawerBody>
      <DrawerFooter>
        <Button variant="secondary" onPress={close}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="primary"
          isPending={submitting}
          onPress={() => void submit()}
          data-cy="shelly-store-password-submit"
        >
          <KeyRoundIcon className="sh:h-4 sh:w-4" /> {t('storePassword.save')}
        </Button>
      </DrawerFooter>
    </StandardDrawer>
  );
}
