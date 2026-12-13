import {
  Description,
  Label,
  NumberField,
  NumberFieldDecrementButton,
  NumberFieldGroup,
  NumberFieldIncrementButton,
  NumberFieldInput,
  Input,
  TextArea,
  TextField,
} from '@heroui/react';
import { Select } from '../../../../../../../components/select/index';
import { getNumberFieldMinimum } from './number-field-minimum';
import { ResourceFlowNodeDto } from '@attraccess/react-query-client';
import { LabeledSwitch, TExists, TFunction } from '@attraccess/plugins-frontend-ui';

/** Opt-in editor widgets a schema property can ask for; see `PluginFlowNodeDefinition.configSchema`. */
export type PropertyControlKind =
  'slider' | 'position' | 'colorTemperature' | 'color' | 'modeSelect' | 'duration' | 'notice' | 'device';

/** One entry of a `device` property: a device and the provider that offers it. */
export interface DeviceChoice {
  provider: string;
  providerName: string;
  deviceId: string;
  title: string;
  type: string;
  model: string | null;
}

export interface Property<TValue> {
  type: 'string' | 'integer' | 'number' | 'object' | 'boolean' | 'array';
  enum?: Array<string | number>;
  oneOf?: Array<EnumValue>;
  default?: TValue;
  additionalProperties?: {
    type: Property<unknown>['type'];
  };
  items?: {
    type: 'object' | 'string' | 'number' | 'integer' | 'boolean';
    properties?: Record<string, Property<unknown>>;
    required?: string[];
    oneOf?: Array<EnumValue>;
  };
  /** An array that holds each of its `items.oneOf` choices at most once. */
  uniqueItems?: boolean;
  properties?: Record<string, Property<unknown>>;
  required?: string[];
  stringVariant?: 'multiline';
  exclusiveMinimum?: number;
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  minItems?: number;
  unit?: string;
  title?: string;
  description?: string;
  refreshesSchema?: boolean;
  readOnly?: boolean;
  /** Kept with the node, not shown. */
  hidden?: boolean;
  /** The field also takes a template expression that is filled in when the flow runs. */
  allowsTemplate?: boolean;
  /** The devices of a `device` property. */
  devices?: DeviceChoice[];
  overrideWithInput?: string;
  isCurrency?: boolean;
  controlKind?: PropertyControlKind;
  /** Colour of a `notice` property. */
  noticeStatus?: 'warning' | 'info';
  /** Title and description per UI language, used instead of `title`/`description` when present. */
  translations?: Record<string, { title?: string; description?: string }>;
}

export interface Props<TValue> {
  nodeType: ResourceFlowNodeDto['type'];
  name: string;
  schema: Property<TValue>;
  tNodeTranslations: TFunction;
  tNodeExists?: TExists;
  value: TValue;
  onChange: (value: TValue, refreshesSchema?: boolean) => void;
  isRequired: boolean;
  hideLabel?: boolean;
}

export function propertyDescription<TValue>(props: Props<TValue>): React.ReactNode {
  const { schema, nodeType, name, tNodeTranslations: t, tNodeExists } = props;
  const helpTextKey = `nodes.${nodeType}.config.${name}.helpText`;
  const docsUrlKey = `nodes.${nodeType}.config.${name}.docsUrl`;
  const docsLabelKey = `nodes.${nodeType}.config.${name}.docsLabel`;
  const helpText = tNodeExists?.(helpTextKey) ? t(helpTextKey) : undefined;
  const docsUrl = tNodeExists?.(docsUrlKey) ? t(docsUrlKey) : undefined;
  const docsLabel = tNodeExists?.(docsLabelKey) ? t(docsLabelKey) : docsUrl;

  let description: React.ReactNode = schema.description
    ? `${schema.description}${schema.unit ? ` (${schema.unit})` : ''}`
    : schema.unit;
  if (schema.overrideWithInput) {
    description = (
      <>
        {description}
        <br />
        {t('nodes.genericConfig.overridableByInput', { fieldName: schema.overrideWithInput })}
      </>
    );
  }
  if (helpText || docsUrl) {
    description = (
      <span className="flex flex-col gap-0.5">
        {description ? <span>{description}</span> : null}
        {helpText ? <span>{helpText}</span> : null}
        {docsUrl ? (
          <a
            href={docsUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="text-primary-500 hover:underline w-fit"
          >
            {docsLabel}
          </a>
        ) : null}
      </span>
    );
  }

  return description;
}

export interface PropertyViewProps<TValue> extends Props<TValue> {
  label: string;
  description: React.ReactNode;
}

/** The description of a choice, which says so when the saved value is none of the options. */
function selectDescription<TValue>(
  { description, tNodeTranslations: t }: PropertyViewProps<TValue>,
  isSettled: boolean,
): React.ReactNode {
  if (!description && isSettled) return undefined;
  return (
    <span className="whitespace-pre-wrap">
      {description}
      {isSettled ? null : <span> {t('nodes.genericConfig.selectAvailableOption')}</span>}
    </span>
  );
}

export type EnumValue = {
  const: string | number;
  title?: string;
  /** Title per UI language, used instead of `title` when present. */
  translations?: Record<string, { title?: string }>;
};

/** A choice may be the empty text (a filter that takes anything), which a select cannot use as a key. */
const EMPTY_CHOICE = '(empty)';
const choiceKey = (value: unknown) => (value === '' ? EMPTY_CHOICE : String(value));

export function StringPropertyInput<TValue>(
  props: PropertyViewProps<TValue> & { enumLabel: (item: EnumValue) => string },
) {
  const { name, nodeType, schema, value, isRequired, hideLabel, label, description, onChange, enumLabel } = props;
  if (schema.enum || schema.oneOf) {
    const enumValues: EnumValue[] = schema.oneOf ?? schema.enum?.map((enumValue) => ({ const: enumValue })) ?? [];
    const isCompatible = enumValues.some((item) => String(item.const) === String(value));
    return (
      <Select
        isRequired={isRequired}
        isInvalid={value !== undefined && !isCompatible}
        label={!hideLabel ? label : undefined}
        aria-label={label}
        value={isCompatible ? choiceKey(value) : ''}
        onChange={(newValue) => onChange((newValue === EMPTY_CHOICE ? '' : newValue) as TValue)}
        description={selectDescription(props, value === undefined || isCompatible || enumValues.length === 0)}
        items={enumValues.map((enumValue) => ({
          key: choiceKey(enumValue.const),
          label: enumLabel(enumValue),
        }))}
      />
    );
  }

  if (schema.stringVariant === 'multiline') {
    const multilineLabel = label;
    const multilineId = `property-input-${nodeType}-${name}`;
    return (
      <div className="flex flex-col gap-2 w-full">
        {!hideLabel && <Label htmlFor={multilineId}>{multilineLabel}</Label>}
        <TextArea
          id={multilineId}
          aria-label={multilineLabel}
          required={isRequired}
          placeholder={hideLabel ? multilineLabel : undefined}
          value={value == null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value as TValue)}
        />
        {description && <Description className="whitespace-pre-wrap">{description}</Description>}
      </div>
    );
  }

  return (
    <TextField
      isRequired={isRequired}
      value={value ? String(value) : ''}
      onChange={(newValue) => onChange(newValue as TValue)}
    >
      {!hideLabel && <Label>{label}</Label>}
      {description && <Description className="block whitespace-pre-wrap">{description}</Description>}
      <Input type="text" placeholder={hideLabel ? label : undefined} />
    </TextField>
  );
}

const NUMBER_FORMAT: Intl.NumberFormatOptions = { maximumFractionDigits: 6 };

export function NumberPropertyInput<TValue>(
  props: PropertyViewProps<TValue> & {
    enumLabel: (item: EnumValue) => string;
    parsedValue: TValue | number;
    setValue: (value: TValue) => void;
  },
) {
  const { schema, value, isRequired, hideLabel, label, description, onChange, enumLabel, parsedValue, setValue } =
    props;
  const enumValues: EnumValue[] | undefined = schema.oneOf ?? schema.enum?.map((enumValue) => ({ const: enumValue }));

  if (enumValues) {
    const isCompatible = enumValues.some((item) => String(item.const) === String(value));
    const selectedValue = isCompatible ? String(value) : '';

    return (
      <Select
        isRequired={isRequired}
        isInvalid={value !== undefined && !isCompatible}
        label={!hideLabel ? label : undefined}
        aria-label={label}
        value={selectedValue}
        onChange={(newValue) => {
          if (newValue == null) return;
          setValue(Number(newValue) as TValue);
        }}
        description={selectDescription(props, value === undefined || isCompatible || enumValues.length === 0)}
        items={enumValues.map((enumValue) => ({
          key: String(enumValue.const),
          label: enumLabel(enumValue),
        }))}
      />
    );
  }

  return (
    <NumberField
      isRequired={isRequired}
      aria-label={label}
      value={Number(parsedValue)}
      onChange={(newValue) => {
        if (!isRequired && Number.isNaN(newValue)) onChange(undefined as TValue);
        else setValue(newValue as TValue);
      }}
      minValue={getNumberFieldMinimum(schema)}
      maxValue={schema.maximum}
      step={schema.multipleOf}
      // Without it a value is rounded to three decimals, on display and when the field is left.
      formatOptions={NUMBER_FORMAT}
    >
      {!hideLabel && <Label>{label}</Label>}
      {description && <Description className="block whitespace-pre-wrap">{description}</Description>}
      <NumberFieldGroup>
        <NumberFieldDecrementButton>-</NumberFieldDecrementButton>
        <NumberFieldInput />
        <NumberFieldIncrementButton>+</NumberFieldIncrementButton>
      </NumberFieldGroup>
    </NumberField>
  );
}

export function BooleanPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { value, hideLabel, label, description, onChange } = props;
  return (
    <div>
      <LabeledSwitch isSelected={value as boolean} onChange={(newValue) => onChange(newValue as TValue)}>
        {!hideLabel ? label : null}
      </LabeledSwitch>
      {description && <Description className="whitespace-pre-wrap">{description}</Description>}
    </div>
  );
}
