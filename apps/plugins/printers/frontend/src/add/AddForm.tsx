// Address and credentials of one printer, with a connection test before it is stored.
import { useState } from 'react';
import { Form } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { addPrinter, PrintersApiError, testPrinter, type DriverSetup, type TestResult } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { localized } from '../shared/format';
import { KeyRequest } from '../shared/KeyRequest';
import { missingFields, PrinterFields, toInput, type FieldValues } from '../shared/PrinterFields';
import { TestResultAlert } from '../shared/TestResultAlert';
import { TextInput } from '../shared/TextInput';

export function AddForm({
  driver,
  initialValues,
  initialName,
  onAdded,
  onBack,
}: {
  driver: DriverSetup;
  initialValues: FieldValues;
  initialName: string;
  onAdded: (deviceId: string) => void;
  onBack: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  const [values, setValues] = useState(initialValues);
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState<'test' | 'add' | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const change = (next: FieldValues) => {
    setValues(next);
    setResult(null);
    setError(null);
  };

  const run = async (kind: 'test' | 'add') => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setResult(null);
    try {
      const input = toInput(driver, values);
      if (kind === 'test') setResult(await testPrinter(input));
      else {
        const printer = await addPrinter({ ...input, name: name.trim() || undefined });
        onAdded(String(printer.id));
      }
    } catch (failure) {
      if (failure instanceof PrintersApiError && failure.result)
        setResult({ result: failure.result, serial: null, name: null, model: null });
      else if (failure instanceof PrintersApiError && failure.code === 'duplicate') setError(t('add.duplicate'));
      else setError(errorText(failure, language));
    } finally {
      setBusy(null);
    }
  };

  const incomplete = missingFields(driver, values);
  return (
    <Form
      className="pr:flex pr:flex-col pr:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void run('add');
      }}
    >
      <h2 className="pr:font-semibold">{driver.name}</h2>
      {driver.steps.length > 1 ? (
        <ol className="pr:list-decimal pr:ps-5 pr:text-sm pr:text-muted">
          {driver.steps.map((step) => (
            <li key={step.en}>{localized(step, language)}</li>
          ))}
        </ol>
      ) : (
        <p className="pr:text-sm pr:text-muted">{localized(driver.steps[0], language)}</p>
      )}
      <TextInput
        label={t('fields.name')}
        value={name}
        onChange={setName}
        placeholder={driver.name}
        isDisabled={busy !== null}
        dataCy="printers-field-name"
      />
      <PrinterFields driver={driver} values={values} onChange={change} isDisabled={busy !== null} />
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
            setError(null);
          }}
        />
      )}
      {result && <TestResultAlert driver={driver} result={result} />}
      {error && <StatusAlert role="alert" status="danger" title={error} data-cy="printers-add-error" />}
      <div className="pr:flex pr:flex-wrap pr:justify-between pr:gap-2">
        <Button variant="secondary" onPress={onBack} isDisabled={busy !== null}>
          {t('common.back')}
        </Button>
        <div className="pr:flex pr:flex-wrap pr:gap-2">
          <Button
            variant="secondary"
            onPress={() => void run('test')}
            isPending={busy === 'test'}
            isDisabled={incomplete || busy !== null}
            data-cy="printers-test"
          >
            {t('add.test')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            isPending={busy === 'add'}
            isDisabled={incomplete || busy !== null}
            data-cy="printers-add"
          >
            {t('add.submit')}
          </Button>
        </div>
      </div>
    </Form>
  );
}
