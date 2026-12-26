// The Settings card "Connection": address and write-only credentials of a printer.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import {
  fetchPrinter,
  fetchSetup,
  PrintersApiError,
  testPrinter,
  updatePrinter,
  type AdminPrinter,
  type DriverSetup,
  type TestResult,
} from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { KeyRequest } from '../shared/KeyRequest';
import { PrinterFields, toInput, type FieldValues } from '../shared/PrinterFields';
import { RefreshNotice } from '../shared/RefreshNotice';
import { TestResultAlert } from '../shared/TestResultAlert';
import { CertificateChange } from './CertificateChange';

export function ConnectionSection({ deviceId, onSaved }: { deviceId: string; onSaved: () => void }) {
  const { language } = usePrinterTranslations();
  const id = Number(deviceId);
  const setup = useQuery({ queryKey: ['printers', 'setup'], queryFn: fetchSetup });
  const printer = useQuery({ queryKey: ['printers', 'admin', id], queryFn: () => fetchPrinter(id) });
  const error = setup.error ?? printer.error;
  if (!setup.data || !printer.data)
    return error ? <StatusAlert status="danger" title={errorText(error, language)} /> : <Spinner />;
  const driver = setup.data.find((item) => item.id === printer.data.driver);
  if (!driver) return null;
  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      <RefreshNotice error={error} />
      {printer.data.certificateChanged && <CertificateChange printer={printer.data} onSaved={onSaved} />}
      <ConnectionForm key={printer.data.id} driver={driver} printer={printer.data} onSaved={onSaved} />
    </div>
  );
}

const valuesOf = (printer: AdminPrinter): FieldValues => ({
  host: printer.host,
  port: printer.port === null ? '' : String(printer.port),
  serial: printer.serial ?? '',
  username: printer.username ?? '',
});

function ConnectionForm({
  driver,
  printer,
  onSaved,
}: {
  driver: DriverSetup;
  printer: AdminPrinter;
  onSaved: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const [values, setValues] = useState(() => valuesOf(printer));
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);
  const [message, setMessage] = useState<{ status: 'success' | 'danger'; text: string } | null>(null);

  const run = async (kind: 'test' | 'save') => {
    if (busy) return;
    setBusy(kind);
    setMessage(null);
    setResult(null);
    try {
      const input = toInput(driver, values);
      if (kind === 'test') setResult(await testPrinter({ ...input, printerId: printer.id }));
      else {
        const saved = await updatePrinter(printer.id, input);
        client.setQueryData(['printers', 'admin', printer.id], saved);
        setValues(valuesOf(saved));
        setMessage({ status: 'success', text: t('common.saved') });
        onSaved();
      }
    } catch (failure) {
      if (failure instanceof PrintersApiError && failure.result)
        setResult({ result: failure.result, serial: null, name: null, model: null });
      else setMessage({ status: 'danger', text: errorText(failure, language) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Form
      className="pr:flex pr:flex-col pr:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run('save');
      }}
    >
      <p className="pr:text-sm pr:text-muted">
        {[driver.name, printer.model, printer.serial].filter(Boolean).join(' · ')}
      </p>
      <PrinterFields
        driver={driver}
        values={values}
        onChange={(next) => {
          setValues(next);
          setResult(null);
          setMessage(null);
        }}
        storedSecrets={printer.storedSecrets}
        isDisabled={busy !== null}
      />
      {driver.authorize && (
        <KeyRequest
          driver={driver}
          host={values.host?.trim() ?? ''}
          port={values.port ? Number(values.port) : null}
          apiKey={values.apiKey ?? ''}
          isDisabled={busy !== null}
          onKey={(apiKey) => {
            setValues((current) => ({ ...current, apiKey }));
            setResult(null);
            setMessage(null);
          }}
        />
      )}
      {result && <TestResultAlert driver={driver} result={result} />}
      {message && (
        <StatusAlert
          role={message.status === 'danger' ? 'alert' : undefined}
          status={message.status}
          title={message.text}
        />
      )}
      <div className="pr:flex pr:flex-wrap pr:justify-end pr:gap-2">
        <Button
          variant="secondary"
          onPress={() => void run('test')}
          isPending={busy === 'test'}
          isDisabled={busy !== null}
        >
          {t('add.test')}
        </Button>
        <Button
          variant="primary"
          type="submit"
          isPending={busy === 'save'}
          isDisabled={busy !== null}
          data-cy="printers-connection-save"
        >
          {t('common.save')}
        </Button>
      </div>
    </Form>
  );
}
