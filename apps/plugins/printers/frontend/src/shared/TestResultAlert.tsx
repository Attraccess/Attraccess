import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { DriverSetup, TestResult } from '../api';
import { usePrinterTranslations } from '../i18n';
import { localized } from './format';

const STATUS = {
  ok: 'success',
  status_only: 'warning',
  auth_failed: 'danger',
  unreachable: 'danger',
  wrong_device: 'danger',
} as const;

/** What the connection test found and, when something is missing, what to do. */
export function TestResultAlert({ driver, result }: { driver: DriverSetup; result: TestResult }) {
  const { t, language } = usePrinterTranslations();
  const found = [result.model, result.serial].filter(Boolean).join(' · ');
  return (
    <StatusAlert
      role={result.result === 'ok' ? undefined : 'alert'}
      status={STATUS[result.result]}
      title={t(`test.${result.result}.title`)}
      data-cy={`printers-test-${result.result}`}
    >
      {result.result === 'status_only' ? localized(driver.statusOnlyHelp, language) : t(`test.${result.result}.text`)}
      {found && ` (${found})`}
    </StatusAlert>
  );
}
