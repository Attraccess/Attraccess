import { useEffect, useMemo } from 'react';
import type { SimpleFlowAction } from '@attraccess/application-models';
import { ResourceFlowNodeType } from '@attraccess/react-query-client';
import { useTranslationState, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../../../../components/select/index';
import type { FlowOwner } from '../flowOwner';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import { localizeProperty } from '../node/editor/property-input/control-kinds/localizeProperty';
import { PropertyInput, type Property } from '../node/editor/property-input/index';
import { initializeValue, isValueValid } from '../node/editor/property-input/schema-values';
import { switchArgumentOf, withDefaultSwitch, type Phase } from './defaultActions';
import de from './de.json';
import en from './en.json';
import { useControlSchema } from './useControlSchema';

const NOTHING = '__nothing__';
const ARGUMENT = 'arg_';

interface Props {
  owner: FlowOwner;
  phase: Phase;
  device: { provider: string; deviceId: string; part: string };
  /** The actions of the part, as the flow editor offers them. */
  actions: NonNullable<Property<unknown>['oneOf']>;
  value: SimpleFlowAction | null;
  /** The action was preselected, not picked: a "set" that is no plain on/off switch then gives way to nothing. */
  isPreset?: boolean;
  onChange: (action: SimpleFlowAction | null) => void;
  onValidityChange: (isValid: boolean) => void;
  /** View-only: the action cannot be changed. */
  isDisabled?: boolean;
}

/** What happens to a device at the start or at the end of a usage session: an action and its arguments, or nothing. */
export function SimpleFlowActionEditor({
  owner,
  phase,
  device,
  actions,
  value,
  isPreset = false,
  onChange,
  onValidityChange,
  isDisabled = false,
}: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const { t: tNode, tExists: tNodeExists } = useTranslations({ de: nodesDe, en: nodesEn });
  const language = useTranslationState((state) => state.language);
  const config = useMemo(
    () => ({
      provider: device.provider,
      deviceId: device.deviceId,
      parts: [device.part],
      ...(value ? { action: value.action } : {}),
    }),
    [device, value],
  );
  // Without an action there are no arguments to ask for.
  const { schema, isLoading } = useControlSchema(owner, config, value !== null);
  const argumentProperties = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(schema?.properties ?? {}).filter(([name]) => name.startsWith(ARGUMENT)),
      ) as Record<string, Property<unknown>>,
    [schema],
  );
  const argumentSchema = useMemo(
    () =>
      ({
        type: 'object',
        properties: argumentProperties,
        required: (schema?.required ?? []).filter((name) => name.startsWith(ARGUMENT)),
      }) as Property<unknown>,
    [argumentProperties, schema],
  );
  const data = useMemo(
    () => Object.fromEntries(Object.entries(value?.args ?? {}).map(([name, argument]) => [ARGUMENT + name, argument])),
    [value],
  );

  // The schema tells what the action asks for: defaults go in, and a switch of "set" gets its on or off.
  useEffect(() => {
    if (!value || !schema || isLoading) return;
    if (isPreset && value.action === 'set' && switchArgumentOf(argumentProperties) === null) {
      onChange(null);
      return;
    }
    // The switch of "set" comes first: the schema's own default for a boolean is false, which would win at the start.
    const withSwitch = withDefaultSwitch(phase, value, argumentProperties);
    const present = Object.fromEntries(
      Object.entries(withSwitch.args).map(([name, argument]) => [ARGUMENT + name, argument]),
    );
    const initial = initializeValue(argumentSchema, present, true) as Record<string, unknown>;
    const args = Object.fromEntries(
      Object.entries(initial)
        .filter(([name]) => name.startsWith(ARGUMENT))
        .map(([name, argument]) => [name.slice(ARGUMENT.length), argument]),
    );
    const next = { ...value, args };
    if (JSON.stringify(next.args) !== JSON.stringify(value.args)) onChange(next);
  }, [value, isPreset, schema, isLoading, argumentSchema, argumentProperties, phase, onChange]);

  const isValid = value === null || (schema !== null && !isLoading && isValueValid(argumentSchema, data, true));
  useEffect(() => onValidityChange(isValid), [isValid, onValidityChange]);

  const choices = actions.map((choice) => ({
    key: String(choice.const),
    label: localizeProperty({ type: 'string', oneOf: [choice] }, language).oneOf?.[0].title ?? String(choice.const),
  }));
  const label = t(`device.${phase}`);

  return (
    <div className="flex flex-col gap-3" data-cy={`simple-flow-${phase}`}>
      <Select
        fullWidth
        label={label}
        isDisabled={isDisabled}
        value={value?.action ?? NOTHING}
        onChange={(key) => onChange(key === NOTHING ? null : { action: key, args: {} })}
        items={[{ key: NOTHING, label: t('device.nothing') }, ...choices]}
        data-cy={`simple-flow-${phase}-select`}
      />
      {value &&
        Object.entries(argumentProperties)
          .filter(([, property]) => !property.hidden)
          .map(([name, property]) => (
            <PropertyInput
              key={name}
              isRequired={argumentSchema.required?.includes(name) ?? false}
              nodeType={ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL}
              tNodeTranslations={tNode}
              tNodeExists={tNodeExists}
              name={name}
              schema={property}
              value={data[name]}
              onChange={(next) => {
                if (isDisabled) return;
                const args = { ...value.args, [name.slice(ARGUMENT.length)]: next };
                onChange({ ...value, args });
              }}
            />
          ))}
    </div>
  );
}
