// What the chosen file is and needs: picture, estimate, plate, and what is checked before it is printed.
import { ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import { previewUrl, type MachineView, type Plate, type PrinterFile } from '../api';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import { deleteText } from '../shared/deleteText';
import { formatDuration, formatGrams } from '../shared/format';
import { PrintChecks } from './PrintChecks';
import { SlicedFor } from './SlicedFor';
import type { PrintStart } from './usePrintStart';

export function PrintSettings({
  view,
  file,
  chosen,
  start,
  isStartable,
  onDelete,
}: {
  view: MachineView;
  file: PrinterFile;
  chosen: Plate;
  start: PrintStart;
  /** False: the file is only kept, nothing can be started now. */
  isStartable: boolean;
  onDelete: () => Promise<void>;
}) {
  const { t, language } = usePrinterTranslations();
  const isDisabled = start.isSending;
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
          <SlicedFor plate={chosen} />
        </div>
        <ConfirmableButton
          label={t('files.delete')}
          icon={<Trash2Icon className="pr:size-4" />}
          status="error"
          confirm={{ title: t('files.deleteTitle'), message: t(deleteText(file), { name: file.name }) }}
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
          onChange={(value) => start.onPlate(Number(value))}
          isDisabled={isDisabled}
        />
      )}
      {isStartable && <PrintChecks view={view} start={start} isDisabled={isDisabled} />}
    </div>
  );
}
