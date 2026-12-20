import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MqttConnectionTestStepResult } from '@attraccess/react-query-client';
import { Spinner } from '@heroui/react';
import { CheckIcon, MinusIcon, XIcon } from 'lucide-react';
import { useEditorTranslations } from '../form/useEditorTranslations';
import type { ConnectionTestState } from '../form/useConnectionTest';

const STEP_ORDER = ['dns', 'tcp', 'tls', 'login'] as const;

function StepIcon({ status }: Readonly<{ status: MqttConnectionTestStepResult['status'] }>) {
  if (status === 'ok') return <CheckIcon size={16} className="text-success" aria-hidden />;
  if (status === 'failed') return <XIcon size={16} className="text-danger" aria-hidden />;
  return <MinusIcon size={16} className="text-muted" aria-hidden />;
}

/** The outcome of the connection test: one summary line and the four steps with what each found. */
export function ConnectionTestResult({
  test,
  isUnsavedForm = false,
  'data-cy': dataCy = 'mqtt-connection-test-result',
}: Readonly<{ test: ConnectionTestState; isUnsavedForm?: boolean; 'data-cy'?: string }>) {
  const { t } = useEditorTranslations();
  const { result, requestError, isRunning, isOutdated } = test;

  if (isRunning) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted" data-cy={`${dataCy}-running`}>
        <Spinner size="sm" /> {t('test.running')}
      </div>
    );
  }

  if (requestError) {
    return (
      <StatusAlert status="danger" title={t('test.requestFailed', { message: requestError })} data-cy={dataCy}>
        {null}
      </StatusAlert>
    );
  }

  if (!result) return null;

  const steps = STEP_ORDER.map(
    (name) =>
      result.steps.find((step) => step.step === name) ??
      ({ step: name, status: 'not_run', durationMs: null, message: null } as MqttConnectionTestStepResult),
  );
  const failed = result.steps.find((step) => step.status === 'failed');
  const total = result.steps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0);

  return (
    <div className="flex flex-col gap-3" data-cy={dataCy} data-ok={result.ok} data-outdated={isOutdated}>
      <StatusAlert
        status={result.ok ? 'success' : 'danger'}
        title={
          result.ok
            ? t('test.works')
            : t('test.fails', {
                step: t(`test.stepNames.${failed?.step ?? result.failedStep}`),
                message: failed?.message ?? '',
              })
        }
        data-cy={`${dataCy}-summary`}
      >
        {result.ok ? t('test.worksDetail', { ms: total }) : null}
      </StatusAlert>

      <ol className="flex flex-col gap-1 text-sm" data-cy={`${dataCy}-steps`}>
        {steps.map((step) => (
          <li key={step.step} className="flex items-start gap-2" data-step={step.step} data-status={step.status}>
            <StepIcon status={step.status} />
            <span className="font-medium">{t(`test.stepShort.${step.step}`)}</span>
            <span className="sr-only">{t(`test.stepStatus.${step.status}`)}</span>
            {step.message && <span className="text-muted break-all">{step.message}</span>}
            {step.durationMs !== null && (
              <span className="text-muted ml-auto whitespace-nowrap">{step.durationMs} ms</span>
            )}
          </li>
        ))}
      </ol>

      {isUnsavedForm && (
        <p className="text-xs text-muted" data-cy={`${dataCy}-unsaved`}>
          {t('test.unsaved')}
        </p>
      )}
      {isOutdated && (
        <p className="text-sm text-warning" data-cy={`${dataCy}-outdated`}>
          {t('test.outdated')}
        </p>
      )}
    </div>
  );
}
