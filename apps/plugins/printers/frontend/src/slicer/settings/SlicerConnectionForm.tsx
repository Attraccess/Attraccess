// The slicer connection with its state, and the limits of slicing.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, ConfirmableButton, PasswordInput, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  MAX_CONCURRENCY,
  MAX_MODEL_MB,
  MAX_RETENTION_DAYS,
  MAX_TIMEOUT_MINUTES,
} from '../../../../shared/slicer/limits';
import { usePrinterTranslations } from '../../i18n';
import { errorText } from '../../shared/errorText';
import { TextInput } from '../../shared/TextInput';
import { refreshSlicerOffered } from '../sidebarState';
import { fetchSlicerStatus, saveSlicerSettings, type SlicerSettingsView } from '../slicerApi';

export const SETTINGS_KEY = ['printers', 'slicer-settings'];
export const STATUS_KEY = ['printers', 'slicer-status'];

const RANGES = {
  concurrency: { min: 1, max: MAX_CONCURRENCY },
  timeout: { min: 1, max: MAX_TIMEOUT_MINUTES },
  maxModel: { min: 1, max: MAX_MODEL_MB },
  retention: { min: 1, max: MAX_RETENTION_DAYS },
};

const isWithin = (text: string, { min, max }: { min: number; max: number }) =>
  /^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max;

export function SlicerConnectionForm({ settings }: { settings: SlicerSettingsView }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const locked = settings.source === 'deployment';
  const [url, setUrl] = useState(settings.url ?? '');
  const [token, setToken] = useState('');
  const [concurrency, setConcurrency] = useState(String(settings.concurrency));
  const [timeout, setTimeoutMinutes] = useState(String(settings.timeoutMinutes));
  const [size, setSize] = useState(String(settings.maxModelMb));
  const [retention, setRetention] = useState(settings.retentionDays === null ? '' : String(settings.retentionDays));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ status: 'success' | 'danger'; text: string } | null>(null);

  const rangeError = (value: string, range: { min: number; max: number }) =>
    isWithin(value, range) ? null : t('slicer.admin.notInRange', range);
  const errors = {
    // An emptied address would not be stored: removing the connection is its own button.
    url: !locked && settings.url && !url.trim() ? t('slicer.admin.urlMissing') : null,
    concurrency: rangeError(concurrency, RANGES.concurrency),
    timeout: rangeError(timeout, RANGES.timeout),
    maxModel: rangeError(size, RANGES.maxModel),
    retention:
      retention.trim() === '' || isWithin(retention, RANGES.retention)
        ? null
        : t('slicer.admin.retentionInvalid', RANGES.retention),
  };
  const edit = (set: (value: string) => void) => (value: string) => {
    setMessage(null);
    set(value);
  };

  const run = async (action: () => Promise<SlicerSettingsView>) => {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await action();
      client.setQueryData(SETTINGS_KEY, saved);
      void refreshSlicerOffered();
      // What is stored now: the address as the server keeps it, none after removing it.
      setUrl(saved.url ?? '');
      setToken('');
      setMessage({ status: 'success', text: t('common.saved') });
      await client.invalidateQueries({ queryKey: STATUS_KEY });
    } catch (failure) {
      setMessage({ status: 'danger', text: errorText(failure, language) });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(() =>
      saveSlicerSettings({
        // The connection only when it was changed: the stored token stays with its address.
        ...(locked || !url.trim() || (url.trim() === settings.url && !token) ? {} : { url: url.trim() }),
        ...(locked || !token ? {} : { token }),
        concurrency: Number(concurrency),
        timeoutMinutes: Number(timeout),
        maxModelMb: Number(size),
        retentionDays: retention.trim() === '' ? null : Number(retention),
      }),
    );

  return (
    <Form
      className="pr:flex pr:flex-col pr:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (Object.values(errors).every((error) => !error)) void save();
      }}
    >
      {locked && <StatusAlert status="accent" title={t('slicer.admin.locked')} />}
      {settings.deploymentProblem && (
        <StatusAlert status="danger" title={t('slicer.admin.deploymentProblem')}>
          {settings.deploymentProblem}
        </StatusAlert>
      )}
      {locked ? (
        settings.url && (
          <p className="pr:break-all pr:text-sm">
            {t('slicer.admin.url')}: {settings.url}
          </p>
        )
      ) : (
        <>
          <TextInput
            label={t('slicer.admin.url')}
            description={t('slicer.admin.urlHelp')}
            placeholder="https://slicer-sidecar:8582"
            value={url}
            onChange={edit(setUrl)}
            error={errors.url}
            dataCy="printers-slicer-url"
          />
          <PasswordInput
            label={t('slicer.admin.token')}
            description={t(settings.tokenConfigured ? 'fields.kept' : 'slicer.admin.tokenHelp')}
            value={token}
            onChange={edit(setToken)}
            autoComplete="new-password"
            fullWidth
            data-cy="printers-slicer-token"
          />
        </>
      )}
      <ConnectionState />
      <TextInput
        label={t('slicer.admin.concurrency')}
        description={t('slicer.admin.range', RANGES.concurrency)}
        value={concurrency}
        onChange={edit(setConcurrency)}
        error={errors.concurrency}
        inputMode="numeric"
      />
      <TextInput
        label={t('slicer.admin.timeout')}
        description={t('slicer.admin.range', RANGES.timeout)}
        value={timeout}
        onChange={edit(setTimeoutMinutes)}
        error={errors.timeout}
        inputMode="numeric"
      />
      <TextInput
        label={t('slicer.admin.maxModel')}
        description={t('slicer.admin.range', RANGES.maxModel)}
        value={size}
        onChange={edit(setSize)}
        error={errors.maxModel}
        inputMode="numeric"
      />
      <TextInput
        label={t('slicer.admin.retention')}
        description={t('slicer.admin.retentionHelp')}
        value={retention}
        onChange={edit(setRetention)}
        error={errors.retention}
        inputMode="numeric"
      />
      {message && (
        <StatusAlert
          role={message.status === 'danger' ? 'alert' : undefined}
          status={message.status}
          title={message.text}
        />
      )}
      <div className="pr:flex pr:flex-wrap pr:justify-end pr:gap-2">
        <Button variant="secondary" onPress={() => void client.refetchQueries({ queryKey: STATUS_KEY })}>
          {t('slicer.admin.check')}
        </Button>
        {!locked && settings.tokenConfigured && (
          <ConfirmableButton
            status="error"
            label={t('slicer.admin.remove')}
            confirm={{ title: t('slicer.admin.removeTitle'), message: t('slicer.admin.removeText') }}
            onConfirm={() => run(() => saveSlicerSettings({ url: null }))}
          />
        )}
        <Button variant="primary" type="submit" isPending={busy} data-cy="printers-slicer-save">
          {t('common.save')}
        </Button>
      </div>
    </Form>
  );
}

/** What the last check of the stored connection said. */
function ConnectionState() {
  const { t, language } = usePrinterTranslations();
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: fetchSlicerStatus });
  if (status.isFetching) return <Spinner size="sm" />;
  // The answer before a failed check says nothing about now.
  if (status.error)
    return (
      <StatusAlert role="alert" status="danger" title={t('slicer.admin.checkFailed')}>
        {errorText(status.error, language)}
      </StatusAlert>
    );
  if (!status.data) return null;
  const { state, orcaslicer } = status.data;
  const tone = { connected: 'success', not_configured: 'accent' } as const;
  const isProblem = !(state in tone);
  return (
    <StatusAlert
      role={isProblem ? 'alert' : undefined}
      status={tone[state as keyof typeof tone] ?? 'danger'}
      title={t(`slicer.state.${state}`, { version: orcaslicer ?? '' })}
      data-cy="printers-slicer-state"
    />
  );
}
