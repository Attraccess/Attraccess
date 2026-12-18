import { CUSTOM_DEVICE_MIN_POLL_SECONDS } from '@attraccess/application-models';
import { HeadersEditor } from '../fields/HeadersEditor';
import { KeyInput } from '../fields/KeyInput';
import { MoreSettings } from '../fields/MoreSettings';
import { NumberInput } from '../fields/NumberInput';
import { QosSelect } from '../fields/QosSelect';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftState } from '../model/draft';
import { stateTopic } from '../samples/stateTopic';
import type { SuggestionSource } from '../samples/suggestions';
import { useFormTranslations } from '../useFormTranslations';

const FIELDS = ['onValue', 'offValue', 'factor', 'key'];
const SOURCE_FIELDS = ['pollSeconds', 'headers', 'staleAfterMinutes', 'qos'];

interface StateMoreFieldsProps {
  path: string;
  state: DraftState;
  onChange: (patch: Partial<DraftState>) => void;
}

export function StateMoreFields({ path, state, onChange }: Readonly<StateMoreFieldsProps>) {
  const { t } = useFormTranslations();
  const { source, type } = state;
  const values: SuggestionSource = {
    connectionId: source.connectionId,
    kind: 'values',
    topic: stateTopic(state),
    path: state.path,
  };
  const paths = [...FIELDS, ...SOURCE_FIELDS.map((field) => `source.${field}`)].map((field) => `${path}.${field}`);
  return (
    <MoreSettings paths={paths}>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {type === 'boolean' && (
          <>
            <SuggestingTextInput
              path={`${path}.onValue`}
              label={t('states.onValue')}
              source={values}
              description={t('states.onOffHint')}
              value={state.onValue}
              onChange={(onValue) => onChange({ onValue })}
            />
            <SuggestingTextInput
              path={`${path}.offValue`}
              label={t('states.offValue')}
              source={values}
              value={state.offValue}
              onChange={(offValue) => onChange({ offValue })}
            />
          </>
        )}
        {type === 'number' && (
          <NumberInput
            path={`${path}.factor`}
            label={t('states.factor')}
            description={t('states.factorHint')}
            value={state.factor}
            onChange={(factor) => onChange({ factor })}
          />
        )}
        {source.kind === 'http' ? (
          <NumberInput
            path={`${path}.source.pollSeconds`}
            label={t('states.pollSeconds')}
            description={t('states.pollSecondsHint')}
            value={source.pollSeconds}
            minValue={CUSTOM_DEVICE_MIN_POLL_SECONDS}
            isInteger
            onChange={(pollSeconds) => onChange({ source: { ...source, pollSeconds } })}
          />
        ) : (
          <>
            <NumberInput
              path={`${path}.source.staleAfterMinutes`}
              label={t('states.staleAfterMinutes')}
              description={t('states.staleAfterMinutesHint')}
              value={source.staleAfterMinutes}
              minValue={1}
              isInteger
              onChange={(staleAfterMinutes) => onChange({ source: { ...source, staleAfterMinutes } })}
            />
            <QosSelect
              path={`${path}.source.qos`}
              value={source.qos}
              onChange={(qos) => onChange({ source: { ...source, qos } })}
            />
          </>
        )}
        <KeyInput path={`${path}.key`} item={state} onChange={onChange} />
      </div>
      {source.kind === 'http' && (
        <HeadersEditor
          path={`${path}.source.headers`}
          headers={source.headers}
          onChange={(headers) => onChange({ source: { ...source, headers } })}
        />
      )}
    </MoreSettings>
  );
}
