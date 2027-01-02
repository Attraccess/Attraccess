// Manual "add a device by IP" form (ATT-496). The optional admin password is
// checked against a protected device and stored encrypted; a wrong one adds nothing.
import { Form } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { addDevice } from '../api';
import { TextFieldRow } from '../shared/TextFieldRow';
import { useShellyTranslations } from '../i18n';
import { Button, PasswordInput, StatusAlert, TranslationMessage } from '@attraccess/plugins-frontend-ui';

export function AddByIpForm({
  onAdded,
  onCancel,
  onDone,
}: {
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
  /** Leaves after the device was added without a page to open yet (it has not told its hardware ID). */
  onDone: () => void;
}) {
  const { t, tMessage } = useShellyTranslations();
  const [ipAddress, setIpAddress] = useState('');
  const [name, setName] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // The device is registered but has not answered yet, so the host cannot name it.
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | TranslationMessage | null>(null);

  // The button is both type="submit" and onPress={submit}, so one click can call
  // this twice; a ref (not the state) because both calls land in the same tick.
  const inFlight = useRef(false);

  const submit = useCallback(async () => {
    if (inFlight.current) return;
    const ip = ipAddress.trim();
    if (!ip) {
      setError({ key: 'add.required' });
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const device = await addDevice({
        ipAddress: ip,
        name: name.trim() || undefined,
        adminPassword: adminPassword.trim() ? adminPassword : undefined,
      });
      setAdminPassword('');
      if (device.hardwareId) onAdded(device.hardwareId);
      else setPending(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }, [ipAddress, name, adminPassword, onAdded]);

  if (pending) {
    return (
      <div className="sh:flex sh:flex-col sh:gap-4">
        <StatusAlert status="warning" title={t('add.pendingTitle')} data-cy="shelly-add-pending">
          {t('add.pending')}
        </StatusAlert>
        <div className="sh:flex sh:justify-end">
          <Button variant="primary" onPress={onDone} data-cy="shelly-add-done">
            {t('common.done')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="sh:flex sh:flex-col sh:gap-4"
    >
      <p className="sh:text-sm sh:text-muted">{t('add.description')}</p>
      <TextFieldRow
        label={t('add.ip')}
        value={ipAddress}
        onChange={setIpAddress}
        placeholder="192.168.1.42"
        required
        dataCy="shelly-add-ip"
      />
      <TextFieldRow
        label={t('add.name')}
        value={name}
        onChange={setName}
        placeholder={t('add.placeholder')}
        dataCy="shelly-add-name"
      />
      <PasswordInput
        label={t('add.password')}
        value={adminPassword}
        onChange={setAdminPassword}
        description={t('add.passwordDescription')}
        autoComplete="new-password"
        data-cy="shelly-add-password"
      />
      {error && (
        <StatusAlert status="danger" title={t('add.error')} data-cy="shelly-add-error">
          {tMessage(error)}
        </StatusAlert>
      )}
      <div className="sh:flex sh:justify-end sh:gap-2 sh:pt-2">
        <Button variant="secondary" onPress={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" type="submit" isPending={submitting} onPress={submit} data-cy="shelly-add-submit">
          <PlusIcon className="sh:h-4 sh:w-4" /> {t('devices.add')}
        </Button>
      </div>
      <input type="submit" hidden />
    </Form>
  );
}
