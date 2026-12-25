// System settings of the slicer: the connection and its state, the limits and the imported profiles.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../../i18n';
import { errorText } from '../../shared/errorText';
import { TextInput } from '../../shared/TextInput';
import { fetchSlicerSettings, fetchSlicerStatus, saveSlicerSettings, type SlicerSettingsView } from '../slicerApi';
import { ProfileImport } from './ProfileImport';

const SETTINGS_KEY = ['printers', 'slicer-settings'];
const STATUS_KEY = ['printers', 'slicer-status'];

export function SlicerAdminSettings() {
  const { t, language } = usePrinterTranslations();
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: fetchSlicerSettings });
  return (
    <div className="pr:flex pr:flex-col pr:gap-4" data-cy="printers-slicer-settings">
      <h3 className="pr:text-base pr:font-semibold">{t('slicer.admin.title')}</h3>
      {settings.isError && <StatusAlert status="danger" title={errorText(settings.error, language)} />}
      {settings.data ? <SettingsForm settings={settings.data} /> : !settings.isError && <Spinner />}
      {settings.data?.tokenConfigured && <ProfileImport />}
    </div>
  );
}

function SettingsForm({ settings }: { settings: SlicerSettingsView }) {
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
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: fetchSlicerStatus });
  const state = status.data?.state;

  const run = async (action: () => Promise<SlicerSettingsView>) => {
    setBusy(true);
    setMessage(null);
    try {
      client.setQueryData(SETTINGS_KEY, await action());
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
        void save();
      }}
    >
      {locked && <StatusAlert status="accent" title={t('slicer.admin.locked')} />}
      {settings.deploymentProblem && <StatusAlert status="danger" title={settings.deploymentProblem} />}
      {locked ? (
        <p className="pr:break-all pr:text-sm">
          {t('slicer.admin.url')}: {settings.url}
        </p>
      ) : (
        <>
          <TextInput
            label={t('slicer.admin.url')}
            description={t('slicer.admin.urlHelp')}
            placeholder="https://slicer-sidecar:8582"
            value={url}
            onChange={setUrl}
            dataCy="printers-slicer-url"
          />
          <TextInput
            label={t('slicer.admin.token')}
            description={t(settings.tokenConfigured ? 'fields.kept' : 'slicer.admin.tokenHelp')}
            value={token}
            onChange={setToken}
            dataCy="printers-slicer-token"
          />
        </>
      )}
      {status.isFetching && <Spinner size="sm" />}
      {state && !status.isFetching && (
        <StatusAlert
          status={state === 'connected' ? 'success' : state === 'not_configured' ? 'accent' : 'danger'}
          title={t(`slicer.state.${state}`, { version: status.data?.orcaslicer ?? '' })}
          data-cy="printers-slicer-state"
        />
      )}
      <TextInput label={t('slicer.admin.concurrency')} value={concurrency} onChange={setConcurrency} type="number" />
      <TextInput label={t('slicer.admin.timeout')} value={timeout} onChange={setTimeoutMinutes} type="number" />
      <TextInput label={t('slicer.admin.maxModel')} value={size} onChange={setSize} type="number" />
      <TextInput
        label={t('slicer.admin.retention')}
        description={t('slicer.admin.retentionHelp')}
        value={retention}
        onChange={setRetention}
        type="number"
      />
      {message && <StatusAlert status={message.status} title={message.text} />}
      <div className="pr:flex pr:flex-wrap pr:justify-end pr:gap-2">
        <Button variant="secondary" onPress={() => void status.refetch()}>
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
