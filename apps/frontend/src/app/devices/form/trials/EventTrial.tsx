import { useCustomDevicesTestEvent } from '@attraccess/react-query-client';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { deviceReasonText } from '../../shared/deviceReasonText';
import { useFormTranslations } from '../useFormTranslations';
import { RawText } from './RawText';
import { TrialProblem } from './TrialProblem';
import { useTrial } from './useTrial';

const SECONDS = 30;

/** Waits for the event, so somebody can press the button and see that it arrives. */
export function EventTrial({ eventKey }: Readonly<{ eventKey: string }>) {
  const { t, language } = useFormTranslations();
  const { mutateAsync } = useCustomDevicesTestEvent();
  const { start, result, problem, isPending } = useTrial((device) =>
    mutateAsync({ body: { ...device, eventKey, seconds: SECONDS } }),
  );
  const event = result?.event;
  return (
    <div className="flex flex-col items-start gap-2" aria-live="polite">
      <Button size="sm" variant="secondary" isPending={isPending} onPress={start} data-cy="device-test-event">
        {t('trials.event')}
      </Button>
      {isPending && <p className="text-sm">{t('trials.listening')}</p>}
      <TrialProblem problem={problem} />
      {event && (
        <div className="w-full min-w-0" data-cy="device-test-event-result">
          <RawText label={t('trials.eventCame', { topic: event.topic })} text={event.text} />
        </div>
      )}
      {result && !event && (
        <StatusAlert
          status="warning"
          title={
            // Nobody asked the device, so the usual text of this reason does not fit.
            result.reason === 'no_reply'
              ? t('trials.eventTimeout', { seconds: SECONDS })
              : t('trials.eventMissing', { reason: deviceReasonText(result.reason, language) })
          }
        />
      )}
      {result && result.ignored.length > 0 && (
        <RawText
          label={t('trials.ignored')}
          text={result.ignored.map(({ topic, text }) => `${topic}: ${text}`).join('\n')}
        />
      )}
    </div>
  );
}
