// What the chosen file needs: estimate, plate, material mapping, the empty bed and whether the session lasts.
import { Checkbox } from '@heroui/react';
import { StatusAlert, TableRowActions } from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import { previewUrl, type MachineView, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { ColorDot } from '../shared/ColorDot';
import { formatClock, formatDuration, formatGrams } from '../shared/format';

export function PrintSettings({
  view,
  file,
  chosen,
  used,
  slotOf,
  endsAt,
  bedConfirmed,
  onPlate,
  onMap,
  onBed,
  onDelete,
}: {
  view: MachineView;
  file: PrinterFile;
  chosen: PrinterFile['plates'][number];
  used: PrinterFile['plates'][number]['filaments'];
  slotOf: (index: number) => number | undefined;
  /** When the running session ends by itself. */
  endsAt: Date | null;
  bedConfirmed: boolean;
  onPlate: (plate: number) => void;
  onMap: (index: number, slot: number) => void;
  onBed: (confirmed: boolean) => void;
  onDelete: () => Promise<void>;
}) {
  const { t, language } = usePrinterTranslations();
  const start = view.rights.start;
  const done = chosen.durationSeconds ? new Date(Date.now() + chosen.durationSeconds * 1000) : null;
  const slots = view.materials.filter((slot) => slot.loaded);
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
        <TableRowActions
          itemName={file.name}
          actions={[
            {
              key: 'delete',
              label: t('files.delete'),
              icon: Trash2Icon,
              tone: 'danger',
              confirm: { title: t('files.deleteTitle'), message: t('files.deleteText', { name: file.name }) },
              onPress: onDelete,
            },
          ]}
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
        />
      )}
      {start &&
        used.map((filament) => (
          <ChoiceSelect
            key={filament.index}
            label={
              <span className="pr:inline-flex pr:items-center pr:gap-2">
                <ColorDot color={filament.color} />
                {t('dialog.filament', {
                  number: filament.index + 1,
                  type: filament.type ?? t('card.unknownMaterial'),
                })}
              </span>
            }
            value={String(slotOf(filament.index) ?? '')}
            options={slots.map((slot) => ({
              value: String(slot.slot),
              label: [slot.name, slot.type].filter(Boolean).join(' · '),
              color: slot.color,
            }))}
            onChange={(value) => onMap(filament.index, Number(value))}
            dataCy={`printers-mapping-${filament.index}`}
          />
        ))}
      {start && endsAt && done && done > endsAt && (
        <StatusAlert status="warning" title={t('dialog.lateTitle')} data-cy="printers-late">
          {t('dialog.lateText', { end: formatClock(endsAt, language), done: formatClock(done, language) })}
        </StatusAlert>
      )}
      {start && (
        <Checkbox isSelected={bedConfirmed} onChange={onBed} data-cy="printers-bed">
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
