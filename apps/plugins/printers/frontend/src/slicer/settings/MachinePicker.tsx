// Vendor and model of the printer and the nozzles people may choose, built-in ones and own printer profiles.
import { importedKey, profileKey, type ProfileRef } from '../../../../shared/slicer/types';
import { usePrinterTranslations } from '../../i18n';
import { SearchSelect } from '../../shared/SearchSelect';
import type { ImportedProfile, MachineProfile } from '../slicerApi';
import { OfferPicker } from './OfferPicker';
import { refOf, withMachines, withModel, type SetupDraft } from './setupDraft';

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
  const models = machines.filter((item) => item.vendor === draft.vendor);
  const nozzles = models.filter((item) => item.model === draft.model).sort((a, b) => a.nozzle - b.nozzle);
  const own = imported.filter((profile) => profile.kind === 'machine');
  const keys = draft.machines.map(profileKey);

  const refs = new Map<string, ProfileRef>();
  const items: { value: string; label: string }[] = [];
  const list = (ref: ProfileRef, label: string) => {
    refs.set(profileKey(ref), ref);
    items.push({ value: profileKey(ref), label });
  };
  for (const item of nozzles)
    list(refOf(item), t('slicer.setup.nozzleSize', { size: item.nozzle.toLocaleString(language) }));
  for (const ref of draft.machines) {
    if (refs.has(profileKey(ref))) continue;
    // One deleted since it was chosen is still listed, so that it can be taken out.
    const name = ref.source === 'builtin' ? ref.name : own.find(({ id }) => id === ref.id)?.name;
    list(ref, name ?? t('slicer.setup.gone'));
  }
  const unused = own.filter(({ id }) => !refs.has(importedKey(id)));

  return (
    <>
      <SearchSelect
        label={t('slicer.setup.vendor')}
        value={draft.vendor}
        options={options(machines.map((item) => item.vendor))}
        onChange={(vendor) => vendor !== draft.vendor && onChange(withModel(draft, vendor, []))}
        placeholder={t('slicer.choices.choose')}
        dataCy="printers-slicing-vendor"
      />
      {draft.vendor && (
        <SearchSelect
          label={t('slicer.setup.model')}
          value={draft.model}
          options={options(models.map((item) => item.model))}
          onChange={(model) =>
            draft.vendor &&
            model !== draft.model &&
            onChange(
              withModel(
                draft,
                draft.vendor,
                models.filter((item) => item.model === model),
              ),
            )
          }
          placeholder={t('slicer.choices.choose')}
          dataCy="printers-slicing-model"
        />
      )}
      {items.length > 0 && (
        <OfferPicker
          label={t('slicer.setup.nozzles')}
          usualLabel={t('slicer.setup.usualNozzle')}
          items={items}
          offered={keys}
          usual={draft.nozzle}
          onChange={(offered, usual) =>
            onChange({
              ...withMachines(
                draft,
                offered.flatMap((key) => refs.get(key) ?? []),
              ),
              nozzle: usual,
            })
          }
          dataCy="printers-slicing-nozzles"
        />
      )}
      {unused.length > 0 && (
        <SearchSelect
          label={t('slicer.setup.ownMachine')}
          description={t('slicer.setup.ownMachineHelp')}
          value={null}
          options={unused.map(({ id, name }) => ({ value: String(id), label: name }))}
          onChange={(id) => onChange(withMachines(draft, [...draft.machines, { source: 'imported', id: Number(id) }]))}
          placeholder={t('slicer.setup.ownMachineAdd')}
          dataCy="printers-slicing-own"
        />
      )}
    </>
  );
}
