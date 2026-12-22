import { useMemo, useRef, useState } from 'react';
import { Alert, AlertContent, AlertDescription, Form } from '@heroui/react';
import { KeyRoundIcon } from 'lucide-react';
import { Button, PageHeader, PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  UpdateSystemSettingsDto,
  useApplyFirstTimeSetupSettings,
  useGetFirstTimeSetupStatus,
  UseGetFirstTimeSetupStatusKeyFn,
  UseGetSystemSettingsKeyFn,
} from '@attraccess/react-query-client';
import { CommunityLicenseButton } from '../../../../components/CommunityLicenseButton';
import { LicenseServerSwitches } from '../../../settings/components/LicenseServerSwitches';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

export type LicenseStepProps = {
  onSuccess?: () => void;
};

/**
 * The license key (optional) and whether this instance contacts the license server and sends telemetry. A new instance
 * contacts it only once both choices are stored, so saving a key and continuing without one both send them.
 */
export function LicenseStep({ onSuccess }: LicenseStepProps) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [licenseKey, setLicenseKey] = useState('');
  // On until declined; a choice stored before the page was reloaded stays.
  const { data: status } = useGetFirstTimeSetupStatus();
  const [edited, setEdited] = useState<Partial<Record<'licenseServerEnabled' | 'telemetryEnabled', boolean>>>({});
  const choices = {
    licenseServerEnabled: edited.licenseServerEnabled ?? status?.licenseServerEnabled ?? true,
    telemetryEnabled: edited.telemetryEnabled ?? status?.telemetryEnabled ?? true,
  };

  const mutateConfig = useMemo(
    () => ({
      onSuccess(_data: unknown, { body }: { body: UpdateSystemSettingsDto }) {
        const message = body.app ? 'success' : 'skipped';
        toast.success({ title: t(`${message}.title`), description: t(`${message}.description`) });
        queryClient.invalidateQueries({ queryKey: UseGetSystemSettingsKeyFn() });
        queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
        setLicenseKey('');
        onSuccess?.();
      },
      onError(error: Error) {
        toast.apiError({
          error: error as ApiError,
          t,
          tExists,
          baseTranslationKey: 'api',
        });
      },
    }),
    [t, tExists, toast, queryClient, onSuccess],
  );

  const { mutate: saveSettings, isPending } = useApplyFirstTimeSetupSettings(undefined, mutateConfig);

  const server = {
    licenseServerEnabled: choices.licenseServerEnabled,
    // Telemetry needs the connection and its switch reads as off without it: store what the switch shows.
    telemetryEnabled: choices.licenseServerEnabled && choices.telemetryEnabled,
  };

  const handleSubmit = () => {
    if (isPending) return;
    const trimmed = licenseKey.trim();
    if (!trimmed) return;
    if (!formRef.current?.checkValidity()) return;
    saveSettings({ body: { app: { licenseKey: trimmed }, server } });
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('title')} subtitle={t('subtitle')} icon={<KeyRoundIcon size={18} />} noMargin />
      <Alert status="default">
        <AlertContent>
          <AlertDescription>{t('intro')}</AlertDescription>
        </AlertContent>
      </Alert>
      <CommunityLicenseButton onAccept={setLicenseKey} isDisabled={isPending} />
      <Form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        className="flex flex-col gap-4"
      >
        <PasswordInput
          label={t('inputs.licenseKey.label')}
          description={t('inputs.licenseKey.description')}
          value={licenseKey}
          onChange={setLicenseKey}
          autoComplete="off"
          isRequired
        />
        <input type="submit" hidden />
      </Form>
      <div className="flex flex-col">
        <LicenseServerSwitches
          {...choices}
          isDisabled={isPending}
          onChange={(change) => setEdited((current) => ({ ...current, ...change }))}
        />
      </div>
      <Button variant="primary" onPress={handleSubmit} isPending={isPending} isDisabled={!licenseKey.trim()}>
        {t('actions.save')}
      </Button>
      <Button variant="secondary" onPress={() => saveSettings({ body: { server } })} isDisabled={isPending}>
        {t('actions.skip')}
      </Button>
    </div>
  );
}
