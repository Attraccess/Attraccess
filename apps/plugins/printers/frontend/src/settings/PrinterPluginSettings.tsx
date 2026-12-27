// System settings: how long prints are kept and how large an uploaded file may be.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { fetchPluginSettings, savePluginSettings, type PluginSettings } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { SlicerAdminSettings } from '../slicer/settings/SlicerAdminSettings';
import { TextInput } from '../shared/TextInput';

export function PrinterPluginSettings() {
  const { language } = usePrinterTranslations();
  const settings = useQuery({ queryKey: ['printers', 'plugin-settings'], queryFn: fetchPluginSettings });
  if (!settings.data)
    return settings.isError ? <StatusAlert status="danger" title={errorText(settings.error, language)} /> : <Spinner />;
  return (
    <div className="pr:flex pr:flex-col pr:gap-8">
      <RefreshNotice error={settings.error} />
      <SettingsForm settings={settings.data} />
      <SlicerAdminSettings />
    </div>
  );
}

function SettingsForm({ settings }: { settings: PluginSettings }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const [days, setDays] = useState(settings.retentionDays === null ? '' : String(settings.retentionDays));
  const [upload, setUpload] = useState(String(settings.maxUploadMb));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ status: 'success' | 'danger'; text: string } | null>(null);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const saved = await savePluginSettings({
        retentionDays: days.trim() === '' ? null : Number(days),
        maxUploadMb: Number(upload),
      });
      client.setQueryData(['printers', 'plugin-settings'], saved);
      setMessage({ status: 'success', text: t('common.saved') });
    } catch (failure) {
      setMessage({ status: 'danger', text: errorText(failure, language) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Form
      className="pr:flex pr:flex-col pr:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <TextInput
        label={t('admin.retention')}
        description={t('admin.retentionHelp')}
        value={days}
        onChange={setDays}
        type="number"
        dataCy="printers-retention"
      />
      <TextInput
        label={t('admin.upload')}
        value={upload}
        onChange={setUpload}
        type="number"
        required
        dataCy="printers-upload-limit"
      />
      {message && (
        <StatusAlert
          role={message.status === 'danger' ? 'alert' : undefined}
          status={message.status}
          title={message.text}
        />
      )}
      <div className="pr:flex pr:justify-end">
        <Button variant="primary" type="submit" isPending={busy} data-cy="printers-settings-save">
          {t('common.save')}
        </Button>
      </div>
    </Form>
  );
}
