import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftEvent } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

interface EventMatchFieldsProps {
  path: string;
  /** Where the event comes from, for the suggestions; the topic may have wildcards. */
  connectionId: string;
  topic: string;
  match: DraftEvent['match'];
  onChange: (match: DraftEvent['match']) => void;
}

/** Narrows an event down to the messages with one value, such as one button of a remote control. */
export function EventMatchFields({ path, connectionId, topic, match, onChange }: Readonly<EventMatchFieldsProps>) {
  const { t } = useFormTranslations();
  return (
    <>
      <LabeledSwitch isSelected={match !== null} onChange={(isOn) => onChange(isOn ? { path: '', value: '' } : null)}>
        {t('events.onlySome')}
      </LabeledSwitch>
      {match && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <SuggestingTextInput
            path={`${path}.value`}
            label={t('events.matchValue')}
            source={{ connectionId, kind: 'values', topic, path: match.path }}
            value={match.value}
            onChange={(value) => onChange({ ...match, value })}
          />
          <SuggestingTextInput
            path={`${path}.path`}
            label={t('states.valuePath')}
            source={{ connectionId, kind: 'paths', topic }}
            description={t('states.valuePathHint')}
            value={match.path}
            onChange={(next) => onChange({ ...match, path: next })}
          />
        </div>
      )}
    </>
  );
}
