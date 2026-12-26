// What the chosen file needs: estimate, plate, material mapping, the empty bed and whether the session lasts.
import { Checkbox } from '@heroui/react';
import { ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import { previewUrl, type MachineView, type MaterialSlot, type Plate, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { ColorDot } from '../shared/ColorDot';
import { deleteText } from '../shared/deleteText';
import { formatDuration, formatGrams } from '../shared/format';
import { slotName } from '../shared/slotName';
import { useClock } from '../shared/useClock';

export function PrintSettings({
  view,
  file,
  chosen,
  start,
  used,
  slots,
  slotOf,
  endsAt,
  bedConfirmed,
  isDisabled,
  onPlate,
  onMap,
  onBed,
  onDelete,
}: {
  view: MachineView;
  file: PrinterFile;
  chosen: Plate;
  /** False: the file is only kept, nothing can be started now. */
  start: boolean;
  /** The filaments that need a slot. */
  used: Plate['filaments'];
  slots: MaterialSlot[];
  slotOf: (index: number) => number | undefined;
  /** When the running session ends by itself. */
  endsAt: Date | null;
  bedConfirmed: boolean;
  isDisabled: boolean;
  onPlate: (plate: number) => void;
  onMap: (index: number, slot: number) => void;
  onBed: (confirmed: boolean) => void;
  onDelete: () => Promise<void>;
}) {
  const { t, language } = usePrinterTranslations();
  const clock = useClock();
  const done = chosen.durationSeconds ? new Date(Date.now() + chosen.durationSeconds * 1000) : null;
  const estimate = [
    chosen.durationSeconds && t('dialog.about', { time: formatDuration(chosen.durationSeconds) }),
    chosen.grams !== null && formatGrams(chosen.grams, language),
    [...new Set(chosen.filaments.map((item) => item.type).filter(Boolean))].join(', '),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      <div className="pr:flex pr:flex-wrap pr:items-start pr:gap-3">
        {chosen.hasPreview && (
          <img
            src={previewUrl(view.printerId, file.id, chosen.plate)}
            crossOrigin="use-credentials"
            alt={t('dialog.preview')}
            className="pr:size-28 pr:rounded-lg pr:bg-surface-secondary pr:object-contain"
          />
        )}
        <div className="pr:flex pr:min-w-0 pr:flex-1 pr:flex-col pr:gap-1">
          <p className="pr:font-medium" data-cy="printers-estimate">
            {estimate || t('dialog.noEstimate')}
          </p>
        </div>
        <ConfirmableButton
          label={t('files.delete')}
          icon={<Trash2Icon className="pr:size-4" />}
          status="error"
          confirm={{ title: t('files.deleteTitle'), message: t(deleteText(file, view.printerId), { name: file.name }) }}
          onConfirm={onDelete}
          isDisabled={isDisabled}
          buttonProps={{ size: 'sm', variant: 'danger-soft' }}
          data-cy="printers-file-delete"
        />
      </div>
      {file.plates.length > 1 && (
        <ChoiceSelect
          label={t('dialog.plate')}
          value={String(chosen.plate)}
          options={file.plates.map((item) => ({
            value: String(item.plate),
            label: t('dialog.plateNumber', { plate: item.plate }),
          }))}
          onChange={(value) => onPlate(Number(value))}
          isDisabled={isDisabled}
        />
      )}
      {start &&
        used.map((filament) => (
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
      {start && endsAt && done && done > endsAt && (
        <StatusAlert status="warning" title={t('dialog.lateTitle')} data-cy="printers-late">
          {t('dialog.lateText', { end: clock(endsAt), done: clock(done) })}
        </StatusAlert>
      )}
      {start && (
        <Checkbox isSelected={bedConfirmed} onChange={onBed} isDisabled={isDisabled} data-cy="printers-bed">
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {t('dialog.bed')}
          </Checkbox.Content>
        </Checkbox>
      )}
    </div>
  );
}
