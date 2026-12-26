// Vendor, model and nozzle of the built-in printer profile, or an imported one instead.
import { usePrinterTranslations } from '../../i18n';
import { ChoiceSelect } from '../../shared/ChoiceSelect';
import type { ImportedProfile, MachineProfile } from '../slicerApi';
import type { SetupDraft } from './setupDraft';

const NONE = 'none';
/** Vendors OrcaSlicer lists under a short code. */
const VENDOR_NAMES: Record<string, string> = { BBL: 'Bambu Lab' };
const options = (values: string[]) =>
  [...new Set(values)]
    .map((value) => ({ value, label: VENDOR_NAMES[value] ?? value }))
    .sort((a, b) => a.label.localeCompare(b.label));

export function MachinePicker({
  draft,
  machines,
  imported,
  onChange,
}: {
  draft: SetupDraft;
  machines: MachineProfile[];
  imported: ImportedProfile[];
  onChange: (draft: SetupDraft) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const current = machines.find((item) => item.vendor === draft.vendor && item.name === draft.machine);
  const models = machines.filter((item) => item.vendor === draft.vendor);
  const nozzles = models.filter((item) => item.model === current?.model).sort((a, b) => a.nozzle - b.nozzle);
  // Another printer: the materials and qualities of the old one do not apply to it, its own are proposed.
  const choose = (vendor: string | null, profile: MachineProfile | undefined) =>
    onChange({ ...draft, vendor, machine: profile?.name ?? null, materials: null, processes: {} });
  const own = imported
    .filter((profile) => profile.kind === 'machine')
    .map((profile) => ({ value: String(profile.id), label: profile.name }));
  // Deleted since it was chosen: still listed, so that another one can be picked.
  if (draft.importedMachine !== null && !own.some((item) => item.value === String(draft.importedMachine)))
    own.push({ value: String(draft.importedMachine), label: t('slicer.setup.gone') });

  return (
    <>
      <ChoiceSelect
        label={t('slicer.setup.vendor')}
        value={draft.vendor ?? ''}
        options={options(machines.map((item) => item.vendor))}
        onChange={(vendor) => choose(vendor, undefined)}
        dataCy="printers-slicing-vendor"
      />
      {draft.vendor && (
        <ChoiceSelect
          label={t('slicer.setup.model')}
          value={current?.model ?? ''}
          options={options(models.map((item) => item.model))}
          onChange={(model) => {
            const same = models.filter((item) => item.model === model);
            choose(draft.vendor, same.find((item) => item.nozzle === 0.4) ?? same[0]);
          }}
          dataCy="printers-slicing-model"
        />
      )}
      {current && (
        <ChoiceSelect
          label={t('slicer.setup.nozzle')}
          value={current.name}
          options={nozzles.map((item) => ({ value: item.name, label: `${item.nozzle.toLocaleString(language)} mm` }))}
          onChange={(name) =>
            choose(
              draft.vendor,
              nozzles.find((item) => item.name === name),
            )
          }
          dataCy="printers-slicing-nozzle"
        />
      )}
      {own.length > 0 && (
        <ChoiceSelect
          label={t('slicer.setup.ownMachine')}
          description={t('slicer.setup.ownMachineHelp')}
          value={draft.importedMachine === null ? NONE : String(draft.importedMachine)}
          options={[{ value: NONE, label: t('slicer.setup.none') }, ...own]}
          onChange={(value) => onChange({ ...draft, importedMachine: value === NONE ? null : Number(value) })}
        />
      )}
    </>
  );
}
