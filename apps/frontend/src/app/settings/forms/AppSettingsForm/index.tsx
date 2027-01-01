import { Select } from '../../../../components/select';
import { normalizeDeviceLanguage } from '@attraccess/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  useApplyFirstTimeSetupSettings,
  useGetFirstTimeSetupStatus,
  UseGetFirstTimeSetupStatusKeyFn,
  useGetSystemSettings,
  useGetSystemLanguage,
  UseGetSystemSettingsKeyFn,
  UseGetSystemLanguageKeyFn,
  useUpdateSystemSettings,
} from '@attraccess/react-query-client';
import { Form, TextField, Label, Input, Description, FieldError, Spinner } from '@heroui/react';
import { Button, PasswordInput, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { CommunityLicenseButton } from '../../../../components/CommunityLicenseButton';
import { ApiErrorAlert } from '../../../../components/ApiErrorAlert';
import { useToastMessage } from '../../../../components/toastProvider';
import { isSetupClosedError } from '../../../first-time-setup/setupClosedError';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

function originOf(value: string): string | null {
  try {
    return new URL(value.trim()).origin;
  } catch {
    return null;
  }
}

export type AppSettingsFormVariant = 'standalone' | 'wizard';

export type AppSettingsFormProps = {
  variant: AppSettingsFormVariant;
  endpoint: 'first-time-setup' | 'settings';
  onNext?: () => void;
  /** The API refused to store the settings because an administrator exists. */
  onSetupClosed?: () => void;
};

export function AppSettingsForm({ variant, endpoint, onNext, onSetupClosed }: AppSettingsFormProps) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const hasEditedLanguage = useRef(false);
  const hasEditedUrl = useRef(false);
  const hasEditedPublicInternetUrl = useRef(false);

  const [url, setUrl] = useState(window.location.origin);
  const [publicInternetUrl, setPublicInternetUrl] = useState(window.location.origin);
  const [licenseKey, setLicenseKey] = useState('');
  const [defaultLanguage, setDefaultLanguage] = useState<'en' | 'de'>(() =>
    normalizeDeviceLanguage(navigator.language),
  );

  const { data: settings, isLoading } = useGetSystemSettings({}, undefined, {
    enabled: variant === 'standalone',
  });

  const { data: systemLanguage } = useGetSystemLanguage({}, undefined, { enabled: variant === 'wizard' });
  useEffect(() => {
    if (variant === 'wizard' && systemLanguage?.configured && !hasEditedLanguage.current) {
      setDefaultLanguage(systemLanguage.defaultLanguage);
    }
  }, [variant, systemLanguage]);

  // An address the installation already has (the domain of a device) wins over the one this page was opened at.
  const { data: setupStatus } = useGetFirstTimeSetupStatus({}, undefined, { enabled: variant === 'wizard' });
  const storedUrl = setupStatus?.url;
  // Saved together with the language: then an empty public address was left empty on purpose.
  const storedPublicUrl = setupStatus?.publicInternetUrl ?? (systemLanguage?.configured ? '' : storedUrl);
  useEffect(() => {
    if (variant !== 'wizard' || !storedUrl) return;
    if (!hasEditedUrl.current) setUrl(storedUrl);
    if (!hasEditedPublicInternetUrl.current) setPublicInternetUrl(storedPublicUrl ?? '');
  }, [variant, storedUrl, storedPublicUrl]);

  useEffect(() => {
    if (variant !== 'standalone' || !settings) return;
    if (!hasEditedUrl.current) setUrl(settings.app.url ?? '');
    if (!hasEditedPublicInternetUrl.current) setPublicInternetUrl(settings.app.publicInternetUrl ?? '');
    if (!hasEditedLanguage.current) setDefaultLanguage(settings.app.defaultLanguage ?? 'de');
  }, [variant, settings]);

  const mutateConfig = useMemo(() => {
    return {
      onSuccess() {
        // The wizard moves on and shows errors on the page: a toast would cover its buttons.
        if (variant === 'standalone') {
          toast.success({
            title: t('success.title'),
            description: t('success.description'),
          });
        }
        queryClient.invalidateQueries({ queryKey: UseGetSystemSettingsKeyFn() });
        queryClient.invalidateQueries({ queryKey: UseGetSystemLanguageKeyFn() });
        if (endpoint === 'first-time-setup') {
          queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
        }
        hasEditedLanguage.current = false;
        // The wizard stays on this page: what was just saved is newer than a status that is still loading.
        hasEditedUrl.current = variant === 'wizard';
        hasEditedPublicInternetUrl.current = variant === 'wizard';
        setLicenseKey('');
        if (variant === 'wizard') onNext?.();
      },
      onError(error: Error) {
        if (variant === 'wizard') {
          if (isSetupClosedError(error)) onSetupClosed?.();
          return;
        }
        toast.apiError({
          error: error as ApiError,
          t,
          tExists,
          baseTranslationKey: 'api',
        });
      },
    };
  }, [endpoint, variant, t, tExists, toast, queryClient, onNext, onSetupClosed]);

  const { mutate: saveSettings, isPending: isSavingNormal } = useUpdateSystemSettings(undefined, mutateConfig);
  const {
    mutate: saveSettingsFirstTimeSetup,
    isPending: isSavingFirstTimeSetup,
    error: setupError,
  } = useApplyFirstTimeSetupSettings(undefined, mutateConfig);

  const isSaving = endpoint === 'first-time-setup' ? isSavingFirstTimeSetup : isSavingNormal;

  const handleSubmit = useCallback(() => {
    if (isSaving || !formRef.current?.checkValidity()) return;

    const payload = {
      body: {
        app: {
          url: url.trim(),
          publicInternetUrl: publicInternetUrl.trim() ? publicInternetUrl.trim() : undefined,
          licenseKey: licenseKey.trim() ? licenseKey.trim() : undefined,
          defaultLanguage,
        },
      },
    };

    if (endpoint === 'first-time-setup') {
      saveSettingsFirstTimeSetup(payload);
    } else {
      saveSettings(payload);
    }
  }, [
    url,
    publicInternetUrl,
    licenseKey,
    defaultLanguage,
    saveSettings,
    saveSettingsFirstTimeSetup,
    endpoint,
    isSaving,
  ]);

  const urlOrigin = originOf(url);
  const opensElsewhere = variant === 'wizard' && urlOrigin !== null && urlOrigin !== window.location.origin;

  const showLoading = variant === 'standalone' && isLoading;

  if (showLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-default-500">
        <Spinner />
        {t('loading')}
      </div>
    );
  }

  return (
    <Form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
      className="flex flex-col gap-4"
    >
      <TextField
        isDisabled={isSaving}
        isRequired
        value={url}
        onChange={(value) => {
          hasEditedUrl.current = true;
          setUrl(value);
        }}
      >
        <Label>{t('inputs.url.label')}</Label>
        <Input type="url" />
        <Description>{t('inputs.url.description')}</Description>
        <FieldError />
      </TextField>
      {opensElsewhere && (
        <StatusAlert status="warning">
          {t('inputs.url.opensElsewhere', { current: window.location.origin })}
        </StatusAlert>
      )}
      <TextField
        isDisabled={isSaving}
        value={publicInternetUrl}
        onChange={(value) => {
          hasEditedPublicInternetUrl.current = true;
          setPublicInternetUrl(value);
        }}
      >
        <Label>{t('inputs.publicInternetUrl.label')}</Label>
        <Input type="url" />
        <Description>{t('inputs.publicInternetUrl.description')}</Description>
        <FieldError />
      </TextField>
      <Select
        label={t('inputs.defaultLanguage.label')}
        popoverProps={{ placement: 'top', offset: 32 }}
        value={defaultLanguage}
        onChange={(next) => {
          if (next === 'en' || next === 'de') {
            hasEditedLanguage.current = true;
            setDefaultLanguage(next);
          }
        }}
        items={[
          { key: 'en', label: 'English' },
          { key: 'de', label: 'Deutsch' },
        ]}
        isDisabled={isSaving}
        fullWidth
      />
      {variant === 'standalone' && (
        <>
          <PasswordInput
            isDisabled={isSaving}
            label={t('inputs.licenseKey.label')}
            description={t('inputs.licenseKey.description')}
            value={licenseKey}
            onChange={setLicenseKey}
            autoComplete="off"
          />
          <CommunityLicenseButton onAccept={setLicenseKey} isDisabled={isSaving} />
        </>
      )}
      {variant === 'wizard' && !!setupError && <ApiErrorAlert error={setupError} />}
      <Button variant="primary" onPress={handleSubmit} isPending={isSaving} isDisabled={showLoading}>
        {variant === 'wizard' ? t('actions.next') : t('actions.save')}
      </Button>
      <input type="submit" hidden />
    </Form>
  );
}
