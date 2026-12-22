import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MqttConnectionTestResult } from '@attraccess/react-query-client';
import { Spinner } from '@heroui/react';
import { useEditorTranslations } from '../form/useEditorTranslations';
import { ConnectionTestReport } from './ConnectionTestReport';

export interface ConnectionTestResultProps {
  result: MqttConnectionTestResult | null;
  /** The test could not be run at all (as opposed to a test that found a failing step). */
  requestError: string | null;
  isRunning: boolean;
  /** The form changed after the test ran. */
  isOutdated: boolean;
  /** Edit only: says that the form's values were tested, not the saved ones. */
  isUnsavedForm?: boolean;
  'data-cy'?: string;
}

/**
 * The connection test as it runs and ends: a spinner, a request that failed, or the report. Always rendered as a polite
 * live region, so a screen reader hears the test start and end.
 */
export function ConnectionTestResult({
  result,
  requestError,
  isRunning,
  isOutdated,
  isUnsavedForm = false,
  'data-cy': dataCy = 'mqtt-connection-test-result',
}: Readonly<ConnectionTestResultProps>) {
  const { t } = useEditorTranslations();

  return (
    // Out of the flow while empty, so it leaves no gap in the page's column; still there for screen readers.
    <div aria-live="polite" className="flex flex-col empty:absolute" data-cy={`${dataCy}-region`}>
      {isRunning && (
        <div className="flex items-center gap-2 text-sm text-muted" data-cy={`${dataCy}-running`}>
          <Spinner size="sm" /> {t('test.running')}
        </div>
      )}
      {!isRunning && requestError && (
        <StatusAlert status="danger" title={t('test.requestFailed')} data-cy={dataCy}>
          {requestError}
        </StatusAlert>
      )}
      {!isRunning && !requestError && result && (
        <ConnectionTestReport result={result} isOutdated={isOutdated} isUnsavedForm={isUnsavedForm} data-cy={dataCy} />
      )}
    </div>
  );
}
