import { ColorArea, ColorField, ColorPicker, ColorSlider, ColorSwatch, Label } from '@heroui/react';
import { useMatterTranslations } from '../../i18n';

/** The picked colour of a `color` command (`#rrggbb`): picked in a popover or typed. */
export function ColorInput({
  value,
  isDisabled,
  onChange,
}: Readonly<{ value: string; isDisabled: boolean; onChange: (hex: string) => void }>) {
  const { t } = useMatterTranslations();
  const label = t('devices.commands.color');
  return (
    <ColorPicker value={value} onChange={(next) => onChange(next.toString('hex').toLowerCase())}>
      <div className="mt:flex mt:items-end mt:gap-2" data-cy="matter-command-color">
        <ColorPicker.Trigger aria-label={label} isDisabled={isDisabled}>
          <ColorSwatch size="lg" />
        </ColorPicker.Trigger>
        <ColorField isDisabled={isDisabled}>
          <Label>{label}</Label>
          <ColorField.Group>
            <ColorField.Input />
          </ColorField.Group>
        </ColorField>
      </div>
      <ColorPicker.Popover>
        <ColorArea aria-label={label} colorSpace="hsb" xChannel="saturation" yChannel="brightness">
          <ColorArea.Thumb />
        </ColorArea>
        <ColorSlider channel="hue" colorSpace="hsb">
          <Label>{t('devices.commands.hue')}</Label>
          <ColorSlider.Track>
            <ColorSlider.Thumb />
          </ColorSlider.Track>
        </ColorSlider>
      </ColorPicker.Popover>
    </ColorPicker>
  );
}
