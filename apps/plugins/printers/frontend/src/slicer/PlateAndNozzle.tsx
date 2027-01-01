// The build plate and the nozzle a file is sliced for.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { PlateType } from '../../../shared/slicer/options';
import type { SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';
import type { PlateSettings } from './plateSettings';

/** The only one there is, said as text: there is nothing to choose. */
function OnlyOne({ label, value }: { label: string; value: string }) {
  return (
    <p className="pr:flex pr:justify-between pr:gap-3 pr:text-sm">
      <span className="pr:font-medium">{label}</span>
      <span className="pr:text-right pr:text-muted">{value}</span>
    </p>
  );
}

export function PlateAndNozzle({
  context,
  settings: { nozzle, isNozzleGone, plate, isPlateGone },
  isDisabled,
  onPlate,
  onNozzle,
}: {
  context: SlicerContext;
  settings: PlateSettings;
  /** Another nozzle was chosen, and what goes with it is still read. */
  isDisabled: boolean;
  onPlate: (plate: PlateType) => void;
  onNozzle: (key: string) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const size = (diameter: number) => `${diameter.toLocaleString(language)} mm`;
  const alike = (diameter: number) => context.nozzles.filter((item) => item.diameter === diameter).length > 1;
  // Two printer profiles of one diameter are told apart by their names.
  const nozzleName = (item: SlicerContext['nozzles'][number]) =>
    alike(item.diameter) ? `${size(item.diameter)} · ${item.name}` : size(item.diameter);
  const { mountedDiameter } = context;
  return (
    <>
      {context.plates.length === 1 && !isPlateGone ? (
        <OnlyOne label={t('slicer.choices.plate')} value={t(`slicer.value.${plate}`)} />
      ) : (
        <ChoiceSelect
          label={t('slicer.choices.plate')}
          value={isPlateGone ? '' : plate}
          options={context.plates.map((item) => ({ value: item, label: t(`slicer.value.${item}`) }))}
          onChange={(value) => onPlate(value as PlateType)}
          dataCy="printers-slicer-build-plate"
        />
      )}
      {context.nozzles.length === 1 && !isNozzleGone ? (
        <OnlyOne label={t('slicer.choices.nozzle')} value={nozzleName(nozzle)} />
      ) : (
        <ChoiceSelect
          label={t('slicer.choices.nozzle')}
          value={isNozzleGone ? '' : nozzle.key}
          options={context.nozzles.map((item) => ({ value: item.key, label: nozzleName(item) }))}
          onChange={onNozzle}
          isDisabled={isDisabled}
          dataCy="printers-slicer-nozzle"
        />
      )}
      {mountedDiameter !== null && mountedDiameter !== nozzle.diameter && (
        <StatusAlert
          status="warning"
          title={t('slicer.choices.otherNozzle', {
            mounted: mountedDiameter.toLocaleString(language),
            chosen: nozzle.diameter.toLocaleString(language),
          })}
        />
      )}
    </>
  );
}
