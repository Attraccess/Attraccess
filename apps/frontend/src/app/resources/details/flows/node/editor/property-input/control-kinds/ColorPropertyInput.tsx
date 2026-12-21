import { ColorArea, ColorField, ColorPicker, ColorSlider, ColorSwatch, Description, Label } from '@heroui/react';
import type { PropertyViewProps } from '../ScalarPropertyInputs';
import { useDetachedFieldLabel } from '../useDetachedFieldLabel';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** `controlKind: 'color'`: a hex colour `#rrggbb`, picked or typed. */
export function ColorPropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema, value, isRequired, hideLabel, label, description, onChange, tNodeTranslations: t } = props;
  const color = typeof value === 'string' && HEX_COLOR.test(value) ? value : '#ffffff';
  const a11y = useDetachedFieldLabel({ label, hideLabel, hasDescription: Boolean(description) });
  return (
    <ColorPicker value={color} onChange={(next) => onChange(next.toString('hex').toLowerCase() as TValue)}>
      <div className="flex flex-col gap-1 w-full">
        {!hideLabel && <Label {...a11y.labelProps}>{label}</Label>}
        {description && (
          <Description {...a11y.descriptionProps} className="whitespace-pre-wrap">
            {description}
          </Description>
        )}
        <div className="flex items-end gap-2 w-full">
          <ColorPicker.Trigger aria-label={t('nodes.genericConfig.color.pick')} isDisabled={schema.readOnly}>
            <ColorSwatch size="lg" />
          </ColorPicker.Trigger>
          <ColorField
            className="min-w-0 flex-1"
            isRequired={isRequired}
            isDisabled={schema.readOnly}
            {...a11y.fieldProps}
          >
            <ColorField.Group>
              <ColorField.Input {...a11y.inputProps} />
            </ColorField.Group>
          </ColorField>
        </div>
      </div>
      <ColorPicker.Popover>
        <ColorArea
          aria-label={label}
          className="max-w-full"
          colorSpace="hsb"
          xChannel="saturation"
          yChannel="brightness"
        >
          <ColorArea.Thumb />
        </ColorArea>
        <ColorSlider channel="hue" className="gap-1 px-1" colorSpace="hsb">
          <Label>{t('nodes.genericConfig.color.hue')}</Label>
          <ColorSlider.Track>
            <ColorSlider.Thumb />
          </ColorSlider.Track>
        </ColorSlider>
      </ColorPicker.Popover>
    </ColorPicker>
  );
}
