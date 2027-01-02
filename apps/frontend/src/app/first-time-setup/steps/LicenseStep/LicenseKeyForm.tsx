import { useState } from 'react';
import { Form } from '@heroui/react';
import { Button, PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiErrorAlert } from '../../../../components/ApiErrorAlert';
import { useSaveSetupLicense } from './useSaveSetupLicense';
import en from './en.json';
import de from './de.json';

interface LicenseKeyFormProps {
  onSuccess: () => void;
  onBack: () => void;
  onSetupClosed: () => void;
}

export function LicenseKeyForm({ onSuccess, onBack, onSetupClosed }: Readonly<LicenseKeyFormProps>) {
  const { t } = useTranslations({ en, de });
  const { save, isSaving, error } = useSaveSetupLicense(onSuccess, onSetupClosed);
  const [licenseKey, setLicenseKey] = useState('');
  const trimmed = licenseKey.trim();

  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed && !isSaving) save(trimmed);
      }}
      className="flex flex-col gap-4"
    >
      <PasswordInput
        label={t('key.label')}
        description={t('key.description')}
        value={licenseKey}
        onChange={setLicenseKey}
        autoComplete="off"
        isRequired
      />
      {!!error && <ApiErrorAlert error={error} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" isPending={isSaving} isDisabled={!trimmed}>
          {t('key.save')}
        </Button>
        <Button variant="ghost" isDisabled={isSaving} onPress={onBack}>
          {t('back')}
        </Button>
      </div>
    </Form>
  );
}
