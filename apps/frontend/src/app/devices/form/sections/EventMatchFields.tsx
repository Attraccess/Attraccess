import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { TextInput } from '../fields/TextInput';
import type { DraftEvent } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

interface EventMatchFieldsProps {
  path: string;
  match: DraftEvent['match'];
  onChange: (match: DraftEvent['match']) => void;
}

/** Narrows an event down to the messages with one value, such as one button of a remote control. */
export function EventMatchFields({ path, match, onChange }: Readonly<EventMatchFieldsProps>) {
  const { t } = useFormTranslations();
  return (
    <>
      <LabeledSwitch isSelected={match !== null} onChange={(isOn) => onChange(isOn ? { path: '', value: '' } : null)}>
        {t('events.onlySome')}
      </LabeledSwitch>
      {match && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TextInput
            path={`${path}.value`}
            label={t('events.matchValue')}
            value={match.value}
            onChange={(value) => onChange({ ...match, value })}
          />
          <TextInput
            path={`${path}.path`}
            label={t('states.valuePath')}
            description={t('states.valuePathHint')}
            value={match.path}
            onChange={(next) => onChange({ ...match, path: next })}
          />
        </div>
      )}
    </>
  );
}
