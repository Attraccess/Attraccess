import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { DriverId, TestResult } from '../api';
import { usePrinterTranslations } from '../i18n';

const STATUS = {
  ok: 'success',
  status_only: 'warning',
  auth_failed: 'danger',
  unreachable: 'danger',
  wrong_device: 'danger',
} as const;

/** What the connection test found and, when something is missing, what to do. */
export function TestResultAlert({ driver, result }: { driver: DriverId; result: TestResult }) {
  const { t } = usePrinterTranslations();
  const found = [result.model, result.serial].filter(Boolean).join(' · ');
  return (
    <StatusAlert
      status={STATUS[result.result]}
      title={t(`test.${result.result}.title`)}
      data-cy={`printers-test-${result.result}`}
    >
      {result.result === 'status_only' ? t(`test.status_only.${driver}`) : t(`test.${result.result}.text`)}
      {found && ` (${found})`}
    </StatusAlert>
  );
}
