import {
  SmtpServiceType,
  ApiError,
  useApplyFirstTimeSetupSettings,
  useGetSystemSettings,
  UseGetFirstTimeSetupStatusKeyFn,
  useUpdateSystemSettings,
  useGetSystemSettingsKey,
} from '@attraccess/react-query-client';
import { Form, TextField, Label, Input, Description, FieldError, Spinner } from '@heroui/react';
import { Select } from '../../../../components/select/index';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, LabeledSwitch, PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../components/toastProvider';
import { isSetupClosedError } from '../../../../utils/apiError';
import { SmtpErrorAlert } from './SmtpErrorAlert';
import { SmtpTestEmail } from './SmtpTestEmail';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

export type SmtpSettingsFormVariant = 'standalone' | 'wizard';

export type SmtpSettingsFormProps = {
  variant: SmtpSettingsFormVariant;
  onNext?: () => void;
  endpoint: 'first-time-setup' | 'settings';
  /** Mail settings are stored already, so an empty password keeps the stored one. */
  isStored?: boolean;
  /** The API refused to store the settings because an administrator exists. */
  onSetupClosed?: () => void;
};

const MAX_PORT = 65_535;
/** The From address may come with a name: `Name <name@example.com>`. */
const CONTAINS_ADDRESS = /[^\s@<>]@[^\s@<>]/;

function isPort(value: string): boolean {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= MAX_PORT;
}

export function SmtpSettingsForm({
  variant,
  endpoint,
  isStored = variant === 'standalone',
  onNext,
  onSetupClosed,
}: SmtpSettingsFormProps) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);

  const [smtpService, setSmtpService] = useState<SmtpServiceType>(SmtpServiceType.SMTP);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('');
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [showsErrors, setShowsErrors] = useState(false);
  /** The first field with an error gets the focus once it is marked. */
  const [focusesError, setFocusesError] = useState(false);

  /** Only the last result is shown: an older one can contradict it. */
  const [lastAttempt, setLastAttempt] = useState<'test' | 'save'>('save');

  const { data: settings, isLoading } = useGetSystemSettings({}, undefined, {
    enabled: variant === 'standalone',
  });

  useEffect(() => {
    if (variant !== 'standalone' || !settings) return;
    const service = settings.smtp.service;
    const nextService: SmtpServiceType =
      service === SmtpServiceType.SMTP || service === SmtpServiceType.OUTLOOK365 ? service : SmtpServiceType.SMTP;
    setSmtpService(nextService);
    if (nextService === SmtpServiceType.OUTLOOK365) {
      setSmtpHost(settings.smtp.host ?? 'smtp.office365.com');
      setSmtpPort(settings.smtp.port != null ? String(settings.smtp.port) : '587');
    } else {
      setSmtpHost(settings.smtp.host ?? '');
      setSmtpPort(settings.smtp.port != null ? String(settings.smtp.port) : '');
    }
    setSmtpSecure(settings.smtp.secure ?? false);
    setSmtpUser(settings.smtp.user ?? '');
    setSmtpFrom(settings.smtp.from ?? '');
    setSmtpPass('');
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
        queryClient.invalidateQueries({ queryKey: [useGetSystemSettingsKey] });
        if (endpoint === 'first-time-setup') {
          queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
        }
        setSmtpPass('');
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

  const smtp = {
    service: smtpService,
    host: smtpHost.trim(),
    port: Number(smtpPort),
    secure: smtpSecure,
    user: smtpUser || undefined,
    pass: smtpPass || undefined,
    from: smtpFrom.trim(),
  };
  const isInvalid = { host: !smtp.host, port: !isPort(smtpPort), from: !CONTAINS_ADDRESS.test(smtp.from) };
  const hasErrors = Object.values(isInvalid).some(Boolean);

  const validate = () => {
    setShowsErrors(hasErrors);
    setFocusesError(hasErrors);
    return !hasErrors;
  };
  useEffect(() => {
    if (!focusesError) return;
    setFocusesError(false);
    formRef.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus();
  }, [focusesError]);

  const handleSubmit = () => {
    if (isSaving || !validate()) return;
    setLastAttempt('save');
    if (endpoint === 'first-time-setup') {
      saveSettingsFirstTimeSetup({ body: { smtp } });
    } else {
      saveSettings({ body: { smtp } });
    }
  };

  const smtpServiceOptions = [
    { key: SmtpServiceType.SMTP, label: t('service.smtp') },
    { key: SmtpServiceType.OUTLOOK365, label: t('service.outlook') },
  ];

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
      validationBehavior="aria"
      className="flex flex-col gap-4"
    >
      <Select
        label={t('inputs.service.label')}
        value={smtpService}
        onChange={(key) => {
          const next = key as SmtpServiceType;
          setSmtpService(next);
          if (next === SmtpServiceType.OUTLOOK365) {
            setSmtpHost('smtp.office365.com');
            setSmtpPort('587');
          }
        }}
        items={smtpServiceOptions}
        isRequired
      />
      <TextField
        isRequired
        isDisabled={smtpService !== SmtpServiceType.SMTP}
        isInvalid={showsErrors && isInvalid.host}
        value={smtpHost}
        onChange={setSmtpHost}
      >
        <Label>{t('inputs.host.label')}</Label>
        <Input />
        <Description>{t('inputs.host.description')}</Description>
        <FieldError>{t('inputs.host.invalid')}</FieldError>
      </TextField>
      <TextField
        isRequired
        isDisabled={smtpService !== SmtpServiceType.SMTP}
        isInvalid={showsErrors && isInvalid.port}
        value={smtpPort}
        onChange={setSmtpPort}
      >
        <Label>{t('inputs.port.label')}</Label>
        <Input type="number" min={1} max={MAX_PORT} />
        <Description>{t('inputs.port.description')}</Description>
        <FieldError>{t('inputs.port.invalid')}</FieldError>
      </TextField>
      <LabeledSwitch isSelected={smtpSecure} onChange={setSmtpSecure} isDisabled={smtpService !== SmtpServiceType.SMTP}>
        {t('inputs.secure.label')}
      </LabeledSwitch>
      <TextField value={smtpUser} onChange={setSmtpUser}>
        <Label>{t('inputs.user.label')}</Label>
        <Input />
        <Description>{t('inputs.user.description')}</Description>
      </TextField>
      <PasswordInput
        label={t('inputs.pass.label')}
        description={t(isStored ? 'inputs.pass.keep' : 'inputs.pass.description')}
        value={smtpPass}
        onChange={setSmtpPass}
        autoComplete="off"
      />
      <TextField isRequired isInvalid={showsErrors && isInvalid.from} value={smtpFrom} onChange={setSmtpFrom}>
        <Label>{t('inputs.from.label')}</Label>
        <Input />
        <Description>{t('inputs.from.description')}</Description>
        <FieldError>{t('inputs.from.invalid')}</FieldError>
      </TextField>
      {variant === 'wizard' && (
        <SmtpTestEmail
          smtp={smtp}
          validateSettings={validate}
          showsResult={lastAttempt === 'test'}
          onSend={() => setLastAttempt('test')}
          onSetupClosed={onSetupClosed}
        />
      )}
      {variant === 'wizard' && (
        <div role="status" className="empty:-mt-4">
          {lastAttempt === 'save' && !!setupError && <SmtpErrorAlert error={setupError} isSentToSender />}
        </div>
      )}
      <Button variant="primary" onPress={handleSubmit} isPending={isSaving} isDisabled={showLoading}>
        {variant === 'wizard' ? t('actions.next') : t('actions.save')}
      </Button>
      <input type="submit" hidden />
    </Form>
  );
}
