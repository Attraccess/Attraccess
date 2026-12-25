// Vendor, model and nozzle of the built-in printer profile, or an imported one instead.
import { usePrinterTranslations } from '../../i18n';
import { ChoiceSelect } from '../../shared/ChoiceSelect';
import type { ImportedProfile, MachineProfile } from '../slicerApi';
import type { SetupDraft } from './setupDraft';

const NONE = 'none';
const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
const option = (value: string) => ({ value, label: value });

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
  const { t } = usePrinterTranslations();
  const current = machines.find((item) => item.vendor === draft.vendor && item.name === draft.machine);
  const models = machines.filter((item) => item.vendor === draft.vendor);
  const nozzles = models.filter((item) => item.model === current?.model).sort((a, b) => a.nozzle - b.nozzle);
  // Another printer: the materials and qualities of the old one do not apply to it.
  const choose = (vendor: string | null, profile: MachineProfile | undefined) =>
    onChange({ ...draft, vendor, machine: profile?.name ?? null, materials: [], processes: {} });
  const own = imported.filter((profile) => profile.kind === 'machine');

  return (
    <>
      <ChoiceSelect
        label={t('slicer.setup.vendor')}
        value={draft.vendor ?? ''}
        options={unique(machines.map((item) => item.vendor)).map(option)}
        onChange={(vendor) => choose(vendor, undefined)}
        dataCy="printers-slicing-vendor"
      />
      {draft.vendor && (
        <ChoiceSelect
          label={t('slicer.setup.model')}
          value={current?.model ?? ''}
          options={unique(models.map((item) => item.model)).map(option)}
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
          options={nozzles.map((item) => ({ value: item.name, label: `${item.nozzle} mm` }))}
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
          options={[
            { value: NONE, label: t('slicer.setup.none') },
            ...own.map((profile) => ({ value: String(profile.id), label: profile.name })),
          ]}
          onChange={(value) => onChange({ ...draft, importedMachine: value === NONE ? null : Number(value) })}
        />
      )}
    </>
  );
}
