// What a person looks at and confirms right before a print: plate and nozzle, a slot for each colour, the empty bed and
// whether the session lasts. Used by the print dialogs of the resource and of the slicer.
import { Checkbox } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MachineView, Plate } from '../api';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { ColorDot } from '../shared/ColorDot';
import { slotName } from '../shared/slotName';
import { useClock } from '../shared/useClock';
import type { PrintStart } from './usePrintStart';

/** What the file was sliced for, as far as it is known. */
export function SlicedFor({ plate: { nozzle, plateType } }: { plate: Plate }) {
  const { t, language } = usePrinterTranslations();
  const parts = [
    plateType && t(`slicer.value.${plateType}`),
    nozzle !== null && t('dialog.nozzle', { size: nozzle.toLocaleString(language) }),
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="pr:text-sm pr:text-muted">{t('dialog.slicedFor', { what: parts.join(' · ') })}</p>;
}

export function PrintChecks({
  view,
  start,
  isDisabled,
}: {
  view: MachineView;
  start: PrintStart;
  isDisabled: boolean;
}) {
  const { t, language } = usePrinterTranslations();
  const clock = useClock();
  const { chosen, used, slots, slotOf, onMap, endsAt, bedConfirmed, onBed } = start;
  if (!chosen) return null;
  const done = chosen.durationSeconds ? new Date(Date.now() + chosen.durationSeconds * 1000) : null;
  const size = (diameter: number) => diameter.toLocaleString(language);
  const isOtherNozzle = chosen.nozzle !== null && view.nozzleDiameter !== null && chosen.nozzle !== view.nozzleDiameter;
  return (
    <>
      {used.map((filament) => (
        <ChoiceSelect
          key={filament.index}
          label={
            <span className="pr:inline-flex pr:items-center pr:gap-2">
              <ColorDot color={filament.color} />
              {chosen.filaments.length === 0
                ? t('dialog.slot')
                : t('dialog.filament', {
                    number: filament.index + 1,
                    type: filament.type ?? t('card.unknownMaterial'),
                  })}
            </span>
          }
          value={String(slotOf(filament.index) ?? '')}
          options={slots.map((slot) => ({
            value: String(slot.slot),
            label: [slotName(slot.name, t), slot.type].filter(Boolean).join(' · '),
            color: slot.color,
          }))}
          onChange={(value) => onMap(filament.index, Number(value))}
          isDisabled={isDisabled}
          dataCy={`printers-mapping-${filament.index}`}
        />
      ))}
      {isOtherNozzle && (
        <StatusAlert status="warning" title={t('dialog.nozzleTitle')} data-cy="printers-other-nozzle">
          {t('dialog.nozzleText', {
            file: size(chosen.nozzle as number),
            printer: size(view.nozzleDiameter as number),
          })}
        </StatusAlert>
      )}
      {endsAt && done && done > endsAt && (
        <StatusAlert status="warning" title={t('dialog.lateTitle')} data-cy="printers-late">
          {t('dialog.lateText', { end: clock(endsAt), done: clock(done) })}
        </StatusAlert>
      )}
      <Checkbox isSelected={bedConfirmed} onChange={onBed} isDisabled={isDisabled} data-cy="printers-bed">
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          {chosen.plateType ? t('dialog.bedWith', { plate: t(`slicer.value.${chosen.plateType}`) }) : t('dialog.bed')}
        </Checkbox.Content>
      </Checkbox>
    </>
  );
}
