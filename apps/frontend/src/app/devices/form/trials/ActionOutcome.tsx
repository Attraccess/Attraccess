import type { CustomDeviceActionTestDto, DeviceActionOutcome } from '@attraccess/react-query-client';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { deviceReasonText } from '../../shared/deviceReasonText';
import { useFormTranslations } from '../useFormTranslations';
import { RawText } from './RawText';

const STATUS: Record<`${DeviceActionOutcome}`, 'success' | 'accent' | 'warning' | 'danger'> = {
  confirmed: 'success',
  sent: 'accent',
  unconfirmed: 'warning',
  rejected: 'danger',
  refused: 'danger',
  unreachable: 'danger',
};

/** How trying an action went, and what the device answered. */
export function ActionOutcome({ result }: Readonly<{ result: CustomDeviceActionTestDto }>) {
  const { t, language } = useFormTranslations();
  const { outcome, reason, data, truncated } = result;
  return (
    <div className="flex w-full min-w-0 flex-col gap-2" data-cy="device-test-action-result">
      <StatusAlert status={STATUS[outcome]} title={t(`trials.outcome.${outcome}`)}>
        {deviceReasonText(reason, language) ?? undefined}
      </StatusAlert>
      {data !== null && data !== undefined && (
        <RawText
          label={t(truncated ? 'trials.rawShortened' : 'trials.raw')}
          text={typeof data === 'string' ? data : JSON.stringify(data, null, 2)}
        />
      )}
    </div>
  );
}
