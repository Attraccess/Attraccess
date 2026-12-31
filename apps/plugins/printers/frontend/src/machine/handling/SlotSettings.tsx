// Which material and colour is in a slot, for spools the printer cannot recognise.
import { useState } from 'react';
import {
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  ColorSwatchPicker,
  ComboBox,
  type Color,
  FieldError,
  Input,
  Label,
  ListBox,
} from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { COMMON_COLORS, filamentOf, FILAMENTS } from '../../../../shared/filament/filaments';
import type { MaterialSlot } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

export function SlotSettings({ slot, operate, onDone }: { slot: MaterialSlot; operate: Operate; onDone: () => void }) {
  const { t } = usePrinterTranslations();
  const [material, setMaterial] = useState<string | null>(filamentOf(slot.type ?? '')?.name ?? null);
  const [color, setColor] = useState(slot.color?.toLowerCase() ?? '#ffffff');
  const choose = (next: Color) => setColor(next.toString('hex').toLowerCase());
  const colorLabel = t('filament.color');
  return (
    <div className="pr:flex pr:flex-col pr:gap-4" data-cy="printers-slot-settings">
      <ComboBox
        className="pr:w-full"
        selectedKey={material}
        onSelectionChange={(key) => setMaterial(key === null ? null : String(key))}
        // A name typed in full counts without picking it from the list; leaving the field would drop it again.
        onInputChange={(text) => {
          const typed = filamentOf(text.trim().toUpperCase());
          if (typed) setMaterial(typed.name);
        }}
        isInvalid={material === null}
        validationBehavior="aria"
      >
        <Label>{t('filament.material')}</Label>
        <ComboBox.InputGroup>
          <Input data-cy="printers-slot-material" autoComplete="off" />
          <ComboBox.Trigger />
        </ComboBox.InputGroup>
        <FieldError>{t('filament.materialMissing')}</FieldError>
        <ComboBox.Popover>
          <ListBox>
            {FILAMENTS.map(({ name }) => (
              <ListBox.Item key={name} id={name} textValue={name}>
                {name}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </ComboBox.Popover>
      </ComboBox>
      {/* Not inside the picker: there a press on a colour would also open its popover. */}
      <ColorSwatchPicker
        aria-label={t('filament.commonColors')}
        value={color}
        onChange={choose}
        className="pr:flex-wrap"
      >
        {COMMON_COLORS.map((item) => (
          <ColorSwatchPicker.Item key={item.key} color={item.color}>
            <ColorSwatchPicker.Swatch className="pr:border pr:border-border" colorName={t(`colors.${item.key}`)} />
            <ColorSwatchPicker.Indicator />
          </ColorSwatchPicker.Item>
        ))}
      </ColorSwatchPicker>
      <ColorPicker value={color} onChange={choose}>
        <div className="pr:flex pr:items-end pr:gap-2">
          <ColorPicker.Trigger aria-label={colorLabel}>
            <ColorSwatch size="lg" className="pr:border pr:border-border" />
          </ColorPicker.Trigger>
          <ColorField>
            <Label>{colorLabel}</Label>
            <ColorField.Group>
              <ColorField.Input data-cy="printers-slot-color" />
            </ColorField.Group>
          </ColorField>
        </div>
        <ColorPicker.Popover>
          <ColorArea aria-label={colorLabel} colorSpace="hsb" xChannel="saturation" yChannel="brightness">
            <ColorArea.Thumb />
          </ColorArea>
          <ColorSlider channel="hue" colorSpace="hsb">
            <Label>{t('filament.hue')}</Label>
            <ColorSlider.Track>
              <ColorSlider.Thumb />
            </ColorSlider.Track>
          </ColorSlider>
        </ColorPicker.Popover>
      </ColorPicker>
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        <OperateButton
          operate={operate}
          name="slot"
          variant="primary"
          isDisabled={material === null}
          operations={[{ action: 'slot', slot: slot.slot, material: material ?? '', color }]}
          onDone={onDone}
        >
          {t('common.save')}
        </OperateButton>
        <Button variant="secondary" onPress={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
