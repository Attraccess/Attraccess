// Which material and colour is on a spool, for spools the printer cannot recognise. One with a tag says why not.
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
import { COMMON_COLORS, filamentOf, FILAMENTS, nearestColor } from '../../../../shared/filament/filaments';
import { isExternalSlot, slotLabel } from '../../../../shared/filament/layout';
import type { MachineView, MaterialSlot } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { OperateButton } from './OperateButton';
import { materialText } from './slotText';
import { Spool } from './Spool';
import { SubviewHeader } from './SubviewHeader';
import type { Operate } from './useOperate';

export function SlotEditor({
  view,
  slot,
  operate,
  onClose,
}: {
  view: MachineView;
  slot: MaterialSlot;
  operate: Operate;
  onClose: () => void;
}) {
  const { t } = usePrinterTranslations();
  const [material, setMaterial] = useState<string | null>(filamentOf(slot.type ?? '')?.name ?? null);
  const [color, setColor] = useState(slot.color?.toLowerCase() ?? '#ffffff');
  const [isTouched, setIsTouched] = useState(false);
  const choose = (next: Color) => {
    setColor(next.toString('hex').toLowerCase());
    // A colour alone cannot be saved.
    setIsTouched(true);
  };
  const mayChange = view.capabilities.includes('slot-settings') && !slot.identified;
  const mayRead = view.capabilities.includes('rfid') && !isExternalSlot(slot);
  const near = nearestColor(color);
  const isChanged = material !== slot.type || color !== slot.color?.toLowerCase();
  const colorLabel = t('filament.color');
  return (
    <div className="pr:flex pr:flex-col pr:gap-3 pr:text-sm" data-cy="printers-slot-settings">
      <SubviewHeader title={t('filament.edit', { slot: slotLabel(slot) })} onBack={onClose} />
      <div className="pr:flex pr:items-start pr:gap-5">
        <Spool
          color={mayChange ? color : slot.color}
          percent={slot.remainingPercent}
          className="pr:hidden pr:w-24 pr:shrink-0 pr:@lg:block"
        />
        <div className="pr:flex pr:min-w-0 pr:flex-1 pr:flex-col pr:gap-3">
          {mayChange ? (
            <>
              <ComboBox
                className="pr:w-full pr:max-w-80"
                variant="secondary"
                selectedKey={material}
                onSelectionChange={(key) => setMaterial(key === null ? null : String(key))}
                // A name typed in full counts without picking it from the list; leaving the field would drop it again.
                onInputChange={(text) => {
                  const typed = filamentOf(text.trim().toUpperCase());
                  if (typed) setMaterial(typed.name);
                }}
                // Nobody is told off before they chose anything.
                isInvalid={material === null && isTouched}
                onBlur={() => setIsTouched(true)}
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
              <div className="pr:flex pr:flex-col pr:gap-1.5">
                <span className="pr:text-muted" data-cy="printers-slot-color-name">
                  {near ? `${colorLabel}: ${t(`colors.${near}`)}` : colorLabel}
                </span>
                <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-2.5">
                  {/* Not inside the picker: there a press on a colour would also open its popover. */}
                  <ColorSwatchPicker
                    aria-label={t('filament.commonColors')}
                    value={color}
                    onChange={choose}
                    variant="square"
                    className="pr:flex-wrap pr:gap-2.5"
                  >
                    {COMMON_COLORS.map((item) => (
                      <ColorSwatchPicker.Item
                        key={item.key}
                        color={item.color}
                        // Its own colour would not show around a white one.
                        className="pr:data-[selected=true]:border-foreground"
                      >
                        <ColorSwatchPicker.Swatch
                          className="pr:border pr:border-border"
                          colorName={t(`colors.${item.key}`)}
                        />
                        <ColorSwatchPicker.Indicator />
                      </ColorSwatchPicker.Item>
                    ))}
                  </ColorSwatchPicker>
                  <ColorPicker value={color} onChange={choose}>
                    <ColorPicker.Trigger aria-label={t('filament.otherColor')} data-cy="printers-slot-other-color">
                      <ColorSwatch size="sm" className="pr:border pr:border-border" />
                      {t('filament.otherColor')}
                    </ColorPicker.Trigger>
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
                      <ColorField>
                        <Label>{t('filament.colorCode')}</Label>
                        <ColorField.Group>
                          <ColorField.Input data-cy="printers-slot-color" />
                        </ColorField.Group>
                      </ColorField>
                    </ColorPicker.Popover>
                  </ColorPicker>
                </div>
              </div>
            </>
          ) : (
            <div>
              <p className="pr:font-semibold">{materialText(slot, t)}</p>
              {slot.identified && <p className="pr:mt-1 pr:text-muted">{t('filament.identified')}</p>}
            </div>
          )}
          <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-2">
            {mayRead && (
              <OperateButton
                operate={operate}
                name="rfid"
                operations={[{ action: 'rfid', slot: slot.slot }]}
                onDone={onClose}
              >
                {t('filament.readSpool')}
              </OperateButton>
            )}
            <span className="pr:flex-1" />
            {mayChange && isChanged ? (
              <OperateButton
                operate={operate}
                name="slot"
                variant="primary"
                isDisabled={material === null}
                operations={[{ action: 'slot', slot: slot.slot, material: material ?? '', color }]}
                onDone={onClose}
              >
                {t('common.save')}
              </OperateButton>
            ) : (
              <Button variant="primary" onPress={onClose} data-cy="printers-slot-back">
                {t('common.back')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
