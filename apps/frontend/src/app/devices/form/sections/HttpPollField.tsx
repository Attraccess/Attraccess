import { CUSTOM_DEVICE_MIN_POLL_SECONDS } from '@attraccess/application-models';
import { NumberInput } from '../fields/NumberInput';
import type { DraftHttpSource } from '../model/httpDraft';
import { useFormTranslations } from '../useFormTranslations';
import type { SourceFieldsProps } from './itemParts';

/** How often a state of an HTTP device is asked for. */
export function HttpPollField({ path, source, onChange }: Readonly<SourceFieldsProps<DraftHttpSource>>) {
  const { t } = useFormTranslations();
  return (
    <NumberInput
      path={`${path}.pollSeconds`}
      label={t('states.pollSeconds')}
      description={t('states.pollSecondsHint')}
      value={source.pollSeconds}
      minValue={CUSTOM_DEVICE_MIN_POLL_SECONDS}
      isInteger
      onChange={(pollSeconds) => onChange({ ...source, pollSeconds })}
    />
  );
}
