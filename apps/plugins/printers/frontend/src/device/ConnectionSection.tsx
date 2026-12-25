// The Settings card "Connection": address and write-only credentials of a printer.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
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
import { OctoPrintAuthorize } from '../shared/OctoPrintAuthorize';
import { PrinterFields, toInput, type FieldValues } from '../shared/PrinterFields';
import { TestResultAlert } from '../shared/TestResultAlert';

export function ConnectionSection({ deviceId, onSaved }: { deviceId: string; onSaved: () => void }) {
  const { language } = usePrinterTranslations();
  const id = Number(deviceId);
  const setup = useQuery({ queryKey: ['printers', 'setup'], queryFn: fetchSetup });
  const printer = useQuery({ queryKey: ['printers', 'admin', id], queryFn: () => fetchPrinter(id) });
  const error = setup.error ?? printer.error;
  if (error) return <StatusAlert status="danger" title={errorText(error, language)} />;
  if (!setup.data || !printer.data) return <Spinner />;
  const driver = setup.data.find((item) => item.id === printer.data.driver);
  if (!driver) return null;
  return <ConnectionForm key={printer.data.id} driver={driver} printer={printer.data} onSaved={onSaved} />;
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

  const run = async (kind: 'test' | 'save', certificate?: string | null) => {
    if (busy) return;
    setBusy(kind);
    setMessage(null);
    setResult(null);
    try {
      const input = { ...toInput(driver, values), ...(certificate ? { certificate } : {}) };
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

  // The new certificate is read first, so that exactly the one shown is accepted.
  const accept = async () => {
    try {
      const test = await testPrinter({ ...toInput(driver, values), printerId: printer.id, certificate: null });
      await run('save', test.certificate);
    } catch (failure) {
      setMessage({ status: 'danger', text: errorText(failure, language) });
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
      {printer.certificateChanged && (
        <StatusAlert status="danger" title={t('certificate.title')} data-cy="printers-certificate-changed">
          <p>{t('certificate.text')}</p>
          <ConfirmableButton
            label={t('certificate.accept')}
            status="warning"
            confirm={{ title: t('certificate.confirmTitle'), message: t('certificate.confirmText') }}
            onConfirm={accept}
            data-cy="printers-certificate-accept"
          />
        </StatusAlert>
      )}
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
      />
      {driver.authorize && (
        <OctoPrintAuthorize
          driver={driver.id}
          host={values.host?.trim() ?? ''}
          port={values.port ? Number(values.port) : null}
          onKey={(apiKey) => setValues((current) => ({ ...current, apiKey }))}
        />
      )}
      {result && <TestResultAlert driver={driver.id} result={result} />}
      {message && <StatusAlert status={message.status} title={message.text} />}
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
