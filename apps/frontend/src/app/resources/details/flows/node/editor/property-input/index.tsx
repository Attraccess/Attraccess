import { useGetBillingConfiguration } from '@attraccess/react-query-client';
import { Description, Input, Label, TextArea, TextField, Button } from '@heroui/react';
import { useCallback, useMemo } from 'react';
import { dbCurrencyToUserCurrency, userCurrencyToDbCurrency } from '@attraccess/shared';
import {
  Property,
  EnumValue,
  Props,
  propertyDescription,
  StringPropertyInput,
  NumberPropertyInput,
  BooleanPropertyInput,
  PropertyViewProps,
} from './ScalarPropertyInputs';
import { PlusIcon, XIcon } from 'lucide-react';
import { initializeValue } from './schema-values';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { localizeProperty } from './control-kinds/localizeProperty';
import { supportsControlKind } from './control-kinds/supportsControlKind';
import { ChoiceListPropertyInput } from './ChoiceListPropertyInput';
import { TemplatePropertyInput } from './TemplatePropertyInput';
import { takesTemplateInsteadOfValue } from './templateValue';
import { ControlKindPropertyInput } from './control-kinds/ControlKindPropertyInput';
import { fieldLabel } from './fieldLabel';
import { isHealthCheckName, parseDeviceHealthIdentifier } from './deviceHealthIdentifier';
import { DeviceHealthIdentifierDisplay } from './DeviceHealthIdentifierDisplay';
import { useSettingsReadOnly } from './settingsReadOnlyContext';

export function ObjectPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const {
    name,
    nodeType,
    schema,
    value,
    hideLabel,
    label,
    description,
    onChange,
    tNodeTranslations: t,
    tNodeExists,
  } = props;
  // View mode shows the entries without the buttons that add or remove them.
  const readOnly = useSettingsReadOnly();
  if (schema.additionalProperties) {
    let content;
    if (Object.entries((value ?? {}) as Record<string, unknown>)?.length === 0) {
      content = <p className="text-sm text-default-500">{t('nodes.' + nodeType + '.config.' + name + '.empty')}</p>;
    } else {
      content = (
        <div className="flex flex-col gap-2">
          {Object.entries(value as Record<string, unknown>).map(([key, currentValueOfKey], index) => (
            <div key={index} className="flex gap-2 items-center">
              <TextField
                value={key}
                onChange={(newKey) => {
                  if (newKey !== key && Object.prototype.hasOwnProperty.call(value, newKey)) return;
                  onChange(
                    Object.fromEntries(
                      Object.entries(value as Record<string, unknown>).map(([existing, entryValue]) =>
                        existing === key ? [newKey, currentValueOfKey] : [existing, entryValue],
                      ),
                    ) as TValue,
                  );
                }}
                isRequired
                className="min-w-0 flex-1"
              >
                <Input placeholder="Header name" />
              </TextField>
              <TextField
                value={currentValueOfKey as string}
                onChange={(newValueOfKey) => onChange({ ...value, [key]: newValueOfKey })}
                isRequired
                className="min-w-0 flex-1"
              >
                <Input placeholder="Header value" />
              </TextField>
              {readOnly ? null : (
                <Button
                  variant="danger-soft"
                  isIconOnly
                  aria-label={t('nodes.genericConfig.object.remove')}
                  onPress={() =>
                    onChange(
                      Object.fromEntries(
                        Object.entries(value as Record<string, unknown>).filter(([k]) => k !== key),
                      ) as TValue,
                    )
                  }
                >
                  <XIcon size={16} />
                </Button>
              )}
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-2">
        {!hideLabel && <small>{label}</small>}
        {description && <Description className="whitespace-pre-wrap">{description}</Description>}
        {content}
        {readOnly ? null : (
          <Button variant="secondary" onPress={() => onChange({ ...value, '': '' })}>
            <PlusIcon size={16} />
            {t('nodes.' + nodeType + '.config.' + name + '.add')}
          </Button>
        )}
      </div>
    );
  }
  if (schema.properties) {
    const objectValue = (value as Record<string, unknown>) ?? {};
    return (
      <div className="flex flex-col gap-4 w-full">
        {!hideLabel && <small>{label}</small>}
        {description && <Description className="whitespace-pre-wrap">{description}</Description>}
        {Object.entries(schema.properties).map(([propertyName, property]) => (
          <PropertyInput
            key={propertyName}
            nodeType={nodeType}
            tNodeTranslations={t}
            tNodeExists={tNodeExists}
            name={`${name}.${propertyName}`}
            schema={property}
            value={objectValue[propertyName]}
            onChange={(newValue, refreshesSchema) =>
              onChange({ ...objectValue, [propertyName]: newValue } as TValue, refreshesSchema)
            }
            isRequired={schema.required?.includes(propertyName) ?? false}
          />
        ))}
      </div>
    );
  }
  throw new Error('Unsupported property type: ' + schema.type);
}

export function ArrayPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const {
    name,
    nodeType,
    schema,
    value,
    hideLabel,
    label,
    description,
    onChange,
    tNodeTranslations: t,
    tNodeExists,
  } = props;
  const arrayValue = (value as Array<unknown>) ?? [];
  const items = schema.items;
  // View mode shows the entries without the buttons that add or remove them.
  const readOnly = useSettingsReadOnly();

  // A node's own texts first; a node without them (a plugin's) gets the generic ones.
  const textOf = (suffix: 'add' | 'empty') => {
    const key = 'nodes.' + nodeType + '.config.' + name + '.' + suffix;
    return tNodeExists && !tNodeExists(key) ? t('nodes.genericConfig.array.' + suffix) : t(key);
  };
  const emptyText = textOf('empty');
  const addText = textOf('add');

  // Every field of a list entry shows a label. One with neither a title nor a text (a plugin's) is named `fallback`.
  const language = useTranslationState((state) => state.language);
  const withFallbackTitle = (schema: Property<unknown>, fieldName: string, fallback: string): Property<unknown> =>
    localizeProperty(schema, language).title ||
    !tNodeExists ||
    tNodeExists(`nodes.${nodeType}.config.${fieldName}.label`)
      ? schema
      : { ...schema, title: fallback };
  // The list itself may have neither too.
  const listName = schema.title ?? (tNodeExists?.(`nodes.${nodeType}.config.${name}.label`) === false ? name : label);

  let content;
  if (arrayValue.length === 0) {
    content = <p className="text-sm text-default-500">{emptyText}</p>;
  } else {
    content = (
      <div className="flex flex-col w-full divide-y divide-default-200">
        {arrayValue.map((row, index) => (
          <div
            key={index}
            className={`grid ${readOnly ? 'grid-cols-1' : 'grid-cols-[1fr_auto]'} gap-2 items-start py-2 first:pt-0 last:pb-0`}
          >
            <div className="flex flex-col gap-2 w-full">
              {items && items.type === 'object' && items.properties ? (
                <>
                  {Object.entries(items.properties).map(([propName, propSchema]) => (
                    <PropertyInput
                      key={propName}
                      nodeType={nodeType}
                      tNodeTranslations={t}
                      tNodeExists={tNodeExists}
                      name={name + '.items.' + propName}
                      schema={withFallbackTitle(propSchema as Property<unknown>, name + '.items.' + propName, propName)}
                      value={(row as Record<string, unknown>)?.[propName]}
                      onChange={(newItemPropValue, refreshesSchema) => {
                        const newArrayValue = [...arrayValue] as Array<Record<string, unknown>>;
                        newArrayValue[index] = {
                          ...(newArrayValue[index] ?? {}),
                          [propName]: newItemPropValue,
                        };
                        onChange(newArrayValue as TValue, refreshesSchema);
                      }}
                      isRequired={items.required?.includes(propName) ?? false}
                    />
                  ))}
                </>
              ) : items ? (
                <PropertyInput
                  nodeType={nodeType}
                  tNodeTranslations={t}
                  tNodeExists={tNodeExists}
                  name={name + '.items'}
                  schema={withFallbackTitle(
                    items as unknown as Property<unknown>,
                    name + '.items',
                    `${listName} ${index + 1}`,
                  )}
                  value={row as unknown}
                  onChange={(newItemValue, refreshesSchema) => {
                    const newArrayValue = [...arrayValue];
                    newArrayValue[index] = newItemValue as unknown;
                    onChange(newArrayValue as TValue, refreshesSchema);
                  }}
                  isRequired={false}
                />
              ) : null}
            </div>
            {readOnly ? null : (
              <div className="flex items-start">
                <Button
                  variant="danger-soft"
                  isIconOnly
                  aria-label={t('nodes.genericConfig.array.remove', { index: index + 1 })}
                  onPress={() => {
                    const copy = (arrayValue as Array<unknown>).filter((_, i) => i !== index);
                    onChange(copy as TValue);
                  }}
                >
                  <XIcon size={16} />
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  const handleAdd = () => {
    const newItem = items ? initializeValue(items as Property<unknown>, undefined, true) : {};
    onChange([...(arrayValue ?? []), newItem] as TValue);
  };

  return (
    <div className="flex flex-col gap-2 w-full">
      {!hideLabel && <small>{label}</small>}
      {description && <Description className="whitespace-pre-wrap">{description}</Description>}
      {content}
      {readOnly ? null : (
        <Button variant="secondary" onPress={handleAdd}>
          <PlusIcon size={16} />
          {addText}
        </Button>
      )}
    </div>
  );
}

export function PropertyInput<TValue>(rawProps: Props<TValue>) {
  const language = useTranslationState((state) => state.language);
  const schema = useMemo(() => localizeProperty(rawProps.schema, language), [rawProps.schema, language]);
  const props: Props<TValue> = { ...rawProps, schema };
  const hasControlKind = supportsControlKind(schema as Property<unknown>);
  const {
    name,
    isRequired,
    tNodeTranslations: t,
    tNodeExists,
    nodeType,
    value,
    onChange: onChangeProp,
    hideLabel,
  } = props;
  const onChange = useCallback(
    (newValue: TValue, refreshesSchema = schema.refreshesSchema) => {
      if (!schema.readOnly) onChangeProp(newValue, refreshesSchema || schema.refreshesSchema);
    },
    [onChangeProp, schema.refreshesSchema, schema.readOnly],
  );
  const label = fieldLabel(schema as Property<unknown>, nodeType, name, t);

  // A control kind shows the unit next to the value itself.
  const description = props.hideDescription
    ? undefined
    : propertyDescription(hasControlKind ? { ...props, schema: { ...schema, unit: undefined } } : props);
  const enumLabel = (item: EnumValue) => {
    const key = `nodes.${nodeType}.config.${name}.enum.${item.const}`;
    return item.title ?? (tNodeExists?.(key) ? t(key) : String(item.const));
  };

  const { data: configuration } = useGetBillingConfiguration();

  const parsedValue = useMemo(() => {
    if (schema.isCurrency) {
      return dbCurrencyToUserCurrency(value as number, configuration?.minorUnit ?? 2);
    }
    return value;
  }, [value, schema.isCurrency, configuration]);

  const setValue = useCallback(
    (newValue: TValue) => {
      if (schema.isCurrency) {
        if (!configuration) {
          return;
        }
        onChange(userCurrencyToDbCurrency(newValue as number, configuration.minorUnit) as TValue);
      } else {
        onChange(newValue);
      }
    },
    [onChange, schema, configuration],
  );

  const deviceIdentifier = isHealthCheckName(nodeType, name) ? parseDeviceHealthIdentifier(value) : null;
  if (deviceIdentifier) {
    return (
      <DeviceHealthIdentifierDisplay
        label={label}
        hideLabel={hideLabel}
        description={description}
        identifier={deviceIdentifier}
      />
    );
  }

  if (takesTemplateInsteadOfValue(schema as Property<unknown>)) {
    return (
      <TemplatePropertyInput
        label={label}
        description={description}
        hideLabel={hideLabel}
        isRequired={isRequired}
        schema={schema as Property<unknown>}
        value={value}
        onChange={(next) => onChange(next as TValue)}
        tNodeTranslations={t}
      >
        <PropertyInput {...rawProps} schema={{ ...rawProps.schema, allowsTemplate: false }} hideLabel hideDescription />
      </TemplatePropertyInput>
    );
  }

  if (hasControlKind) {
    return (
      <ControlKindPropertyInput
        {...props}
        label={label}
        description={description}
        onChange={onChange}
        enumLabel={enumLabel}
      />
    );
  }

  if (schema.readOnly) {
    return (
      <TextField
        isReadOnly
        value={value == null ? '' : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}
      >
        {!hideLabel && <Label>{label}</Label>}
        {description && <Description className="block whitespace-pre-wrap">{description}</Description>}
        <TextArea aria-label={label} />
      </TextField>
    );
  }

  if (!configuration && schema.isCurrency) {
    const currencyLabel = label;
    return (
      <TextField isDisabled isRequired={isRequired}>
        {!hideLabel && <Label>{currencyLabel}</Label>}
        <Input type="text" placeholder={hideLabel ? currencyLabel : undefined} />
      </TextField>
    );
  }

  const view = { ...props, label, description, onChange };
  switch (schema.type) {
    case 'string':
      return <StringPropertyInput {...view} enumLabel={enumLabel} />;
    case 'integer':
    case 'number':
      return <NumberPropertyInput {...view} enumLabel={enumLabel} parsedValue={parsedValue} setValue={setValue} />;
    case 'object':
      return <ObjectPropertyInput {...view} />;
    case 'array':
      if (schema.uniqueItems && schema.items?.oneOf) return <ChoiceListPropertyInput {...view} enumLabel={enumLabel} />;
      return <ArrayPropertyInput {...view} />;
    case 'boolean':
      return <BooleanPropertyInput {...view} />;
  }
  throw new Error('Unsupported property type: ' + schema.type);
}

export { type Property } from './ScalarPropertyInputs';
