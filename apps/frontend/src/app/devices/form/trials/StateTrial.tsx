import { Button } from '@attraccess/plugins-frontend-ui';
import { useDeviceForm } from '../DeviceFormContext';
import { DeviceReadingText } from '../../shared/DeviceReadingText';
import type { DraftState } from '../model/draft';
import { useDeviceKindApi } from '../useDeviceKindApi';
import { useFormTranslations } from '../useFormTranslations';
import { RawText } from './RawText';
import { TrialProblem } from './TrialProblem';
import { useTrial } from './useTrial';

/** Reads one state now and shows both what the device sent and what Attraccess makes of it. */
export function StateTrial({ state }: Readonly<{ state: DraftState }>) {
  const { t } = useFormTranslations();
  const { kind } = useDeviceForm();
  const { mutateAsync } = useDeviceKindApi(kind).testState;
  const { start, result, problem, isPending } = useTrial((device) =>
    mutateAsync({ body: { ...device, stateKey: state.key } }),
  );
  const options = state.options.map(({ value, match, name, isSaved }) => ({
    value: isSaved ? value : match,
    name: { en: name || match, de: name || match },
  }));
  return (
    <div className="flex flex-col items-start gap-2" aria-live="polite">
      <Button size="sm" variant="secondary" isPending={isPending} onPress={start} data-cy="device-test-state">
        {t('trials.state')}
      </Button>
      {isPending && state.source.kind === 'mqtt' && <p className="text-sm text-muted">{t('trials.stateWaiting')}</p>}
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
