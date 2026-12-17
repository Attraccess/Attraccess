import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useDeviceForm } from '../DeviceFormContext';
import { deviceReasonText } from '../../shared/deviceReasonText';
import { useDeviceKindApi } from '../useDeviceKindApi';
import { useFormTranslations } from '../useFormTranslations';
import { TrialProblem } from './TrialProblem';
import { useTrial } from './useTrial';

/** Tells whether a connection works before the device is saved. */
export function ConnectionTrial({ connectionId }: Readonly<{ connectionId: string }>) {
  const { t, language } = useFormTranslations();
  const { kind } = useDeviceForm();
  const { mutateAsync } = useDeviceKindApi(kind).testConnection;
  const { start, result, problem, isPending } = useTrial((device) =>
    mutateAsync({ body: { ...device, connectionId } }),
  );
  return (
    <div className="flex flex-col items-start gap-2" aria-live="polite">
      <Button size="sm" variant="secondary" isPending={isPending} onPress={start} data-cy="device-test-connection">
        {t('trials.connection')}
      </Button>
      <TrialProblem problem={problem} />
      {result && (
        <StatusAlert
          status={result.works ? 'success' : 'warning'}
          title={
            result.works
              ? t('trials.connectionWorks')
              : t('trials.connectionFails', { reason: deviceReasonText(result.reason, language) })
          }
          data-cy="device-test-connection-result"
        >
          {typeof result.status === 'number' ? t('trials.connectionStatus', { status: result.status }) : undefined}
        </StatusAlert>
      )}
    </div>
  );
}
