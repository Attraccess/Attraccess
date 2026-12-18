import { Button } from '@attraccess/plugins-frontend-ui';
import { useDeviceForm } from '../DeviceFormContext';
import { DeviceReadingText } from '../../shared/DeviceReadingText';
import type { DraftState } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { RawText } from './RawText';
import { TrialProblem } from './TrialProblem';
import { useTrial } from './useTrial';

interface StateTrialProps<Source> {
  state: DraftState<Source>;
  /** The reading waits for the device's next message, which may take a while. */
  waitsForMessage: boolean;
}

/** Reads one state now and shows both what the device sent and what Attraccess makes of it. */
export function StateTrial<Source>({ state, waitsForMessage }: Readonly<StateTrialProps<Source>>) {
  const { t } = useFormTranslations();
  const { api } = useDeviceForm();
  const { start, result, problem, isPending } = useTrial((device) => api.testState({ ...device, stateKey: state.key }));
  const options = state.options.map(({ value, match, name, isSaved }) => ({
    value: isSaved ? value : match,
    name: { en: name || match, de: name || match },
  }));
  return (
    <div className="flex flex-col items-start gap-2" aria-live="polite">
      <Button size="sm" variant="secondary" isPending={isPending} onPress={start} data-cy="device-test-state">
        {t('trials.state')}
      </Button>
      {isPending && waitsForMessage && <p className="text-sm text-muted">{t('trials.stateWaiting')}</p>}
      <TrialProblem problem={problem} />
      {result && (
        <div className="flex w-full min-w-0 flex-col gap-2 text-sm" data-cy="device-test-state-result">
          <div>
            {t('trials.value')} <DeviceReadingText kind={{ ...state, options }} reading={result.reading} isDetailed />
          </div>
          {typeof result.raw === 'string' && (
            <RawText label={t(result.truncated ? 'trials.rawShortened' : 'trials.raw')} text={result.raw} />
          )}
        </div>
      )}
    </div>
  );
}
