import { Button, Description, Input, Label, TextField } from '@heroui/react';
import { BracesIcon, SlidersHorizontalIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { Property } from './ScalarPropertyInputs';
import { initializeValue } from './schema-values';
import { isTemplateValue } from './templateValue';

interface Props {
  schema: Property<unknown>;
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  description: ReactNode;
  hideLabel?: boolean;
  isRequired: boolean;
  tNodeTranslations: TFunction;
  /** The field for a fixed value. */
  children: ReactNode;
}

/** A field that holds either a fixed value or a template expression, e.g. a number taken from an earlier node. */
export function TemplatePropertyInput(props: Readonly<Props>) {
  const { schema, value, onChange, label, description, hideLabel, isRequired, tNodeTranslations: t, children } = props;
  const [wantsTemplate, setWantsTemplate] = useState(false);
  const isTemplate = wantsTemplate || isTemplateValue(value);

  const switchToTemplate = () => {
    setWantsTemplate(true);
    onChange('');
  };
  const switchToFixed = () => {
    setWantsTemplate(false);
    onChange(initializeValue(schema, undefined, isRequired));
  };

  return (
    <div className="flex flex-col items-start gap-1 w-full">
      {isTemplate ? (
        <TextField
          className="w-full"
          isRequired={isRequired}
          aria-label={hideLabel ? label : undefined}
          value={typeof value === 'string' ? value : ''}
          onChange={onChange}
        >
          {!hideLabel && <Label>{label}</Label>}
          <Input type="text" className="font-mono" placeholder="{{device.value}}" />
          <Description className="whitespace-pre-wrap">
            {description}
            {description ? ' ' : null}
            {t('nodes.genericConfig.template.hint', { example: '{{device.value}}' })}
          </Description>
        </TextField>
      ) : (
        children
      )}
      <Button type="button" size="sm" variant="ghost" onPress={isTemplate ? switchToFixed : switchToTemplate}>
        {isTemplate ? <SlidersHorizontalIcon size={14} /> : <BracesIcon size={14} />}
        {t(isTemplate ? 'nodes.genericConfig.template.useFixed' : 'nodes.genericConfig.template.use')}
      </Button>
    </div>
  );
}
