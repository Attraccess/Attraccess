import { KeyInput } from '../fields/KeyInput';
import { MaybeSuggestingTextInput } from '../fields/MaybeSuggestingTextInput';
import { MoreSettings } from '../fields/MoreSettings';
import { NumberInput } from '../fields/NumberInput';
import type { DraftState } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import type { StateParts } from './itemParts';

const FIELDS = ['onValue', 'offValue', 'factor', 'key'];

interface StateMoreFieldsProps<Source> {
  path: string;
  state: DraftState<Source>;
  parts: StateParts<Source>;
  onChange: (patch: Partial<DraftState<Source>>) => void;
}

export function StateMoreFields<Source>({ path, state, parts, onChange }: Readonly<StateMoreFieldsProps<Source>>) {
  const { t } = useFormTranslations();
  const { source, type } = state;
  const { MoreFields, MoreBelow } = parts;
  const values = parts.valueSource?.(state);
  const setSource = (next: Source) => onChange({ source: next });
  return (
    <MoreSettings paths={[...FIELDS, ...parts.morePaths].map((field) => `${path}.${field}`)}>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {type === 'boolean' && (
          <>
            <MaybeSuggestingTextInput
              path={`${path}.onValue`}
              label={t('states.onValue')}
              source={values}
              description={t('states.onOffHint')}
              value={state.onValue}
              onChange={(onValue) => onChange({ onValue })}
            />
            <MaybeSuggestingTextInput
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
        <MoreFields path={`${path}.source`} source={source} onChange={setSource} />
        <KeyInput path={`${path}.key`} item={state} onChange={onChange} />
      </div>
      {MoreBelow && <MoreBelow path={`${path}.source`} source={source} onChange={setSource} />}
    </MoreSettings>
  );
}
