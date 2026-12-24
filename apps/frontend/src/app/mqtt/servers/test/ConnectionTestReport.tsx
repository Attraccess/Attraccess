import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MqttConnectionTestResult, MqttConnectionTestStepResult } from '@attraccess/react-query-client';
import { CheckIcon, MinusIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEditorTranslations } from '../form/useEditorTranslations';

const STEP_ORDER = ['dns', 'tcp', 'tls', 'login'] as const;

const STEP_ICONS: Record<MqttConnectionTestStepResult['status'], ReactNode> = {
  ok: <CheckIcon size={16} className="text-success" aria-hidden />,
  failed: <XIcon size={16} className="text-danger" aria-hidden />,
  skipped: <MinusIcon size={16} className="text-muted" aria-hidden />,
  not_run: <MinusIcon size={16} className="text-muted" aria-hidden />,
};

interface ConnectionTestReportProps {
  result: MqttConnectionTestResult;
  isOutdated: boolean;
  isUnsavedForm: boolean;
  'data-cy': string;
}

/** A finished connection test: one summary line and the four steps with what each found. */
export function ConnectionTestReport({
  result,
  isOutdated,
  isUnsavedForm,
  'data-cy': dataCy,
}: Readonly<ConnectionTestReportProps>) {
  const { t } = useEditorTranslations();
  const steps = STEP_ORDER.map(
    (name) =>
      result.steps.find((step) => step.step === name) ??
      ({ step: name, status: 'not_run', durationMs: null, message: null } as MqttConnectionTestStepResult),
  );
  const failed = result.steps.find((step) => step.status === 'failed');
  const failedStepName = result.ok ? '' : t(`test.stepNames.${failed?.step ?? result.failedStep}`);
  const total = result.steps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0);

  return (
    <div className="flex flex-col gap-3" data-cy={dataCy} data-ok={result.ok} data-outdated={isOutdated}>
      {result.ok ? (
        <StatusAlert status="success" title={t('test.works')} data-cy={`${dataCy}-summary`}>
          {t('test.worksDetail', { ms: total })}
        </StatusAlert>
      ) : (
        <StatusAlert
          status="danger"
          title={
            failed?.message
              ? t('test.fails', { step: failedStepName, message: failed.message })
              : t('test.failsWithoutMessage', { step: failedStepName })
          }
        />
      )}

      <ol className="flex flex-col gap-1 text-sm" data-cy={`${dataCy}-steps`}>
        {steps.map((step) => (
          <li key={step.step} className="flex items-start gap-2" data-step={step.step} data-status={step.status}>
            {STEP_ICONS[step.status]}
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
