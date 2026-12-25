// The form of one printer's slicing settings.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, LabeledSwitch, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { PLATE_TYPES } from '../../../../shared/slicer/options';
import { QUALITIES, type ProfileRef } from '../../../../shared/slicer/types';
import { usePrinterTranslations } from '../../i18n';
import { ChoiceSelect } from '../../shared/ChoiceSelect';
import { errorText } from '../../shared/errorText';
import {
  fetchMachineOptions,
  saveSlicing,
  type ImportedProfile,
  type MachineProfile,
  type SlicingView,
} from '../slicerApi';
import { MachinePicker } from './MachinePicker';
import { draftOf, materialName, MAX_MATERIALS, proposed, refKey, setupOf, type SetupDraft } from './setupDraft';

interface Choice {
  ref: ProfileRef;
  label: string;
}

export function SlicingForm({
  printerId,
  view,
  machines,
  imported,
  onSaved,
}: {
  printerId: number;
  view: SlicingView;
  machines: MachineProfile[];
  imported: ImportedProfile[];
  onSaved: (view: SlicingView) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const [edited, setDraft] = useState<SetupDraft>(() => draftOf(view.setup, view.suggestion));
  const [maySlice, setMaySlice] = useState(view.membersMaySlice);
  const [advanced, setAdvanced] = useState(view.membersAdvanced);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ status: 'success' | 'danger'; text: string } | null>(null);

  const profile = machines.find((item) => item.vendor === edited.vendor && item.name === edited.machine);
  const options = useQuery({
    queryKey: ['printers', 'slicer-options', profile?.vendor, profile?.name],
    queryFn: () => fetchMachineOptions(profile?.vendor ?? '', profile?.name ?? ''),
    enabled: !!profile,
  });
  const draft = profile && options.data ? proposed(edited, profile, options.data) : edited;
  const setup = setupOf(draft);

  /** The profiles of one kind: built-in ones of the printer, imported ones and whatever is already chosen. */
  const choices = (kind: 'process' | 'filament', chosen: ProfileRef[]): Choice[] => {
    const names = (kind === 'process' ? options.data?.processes : options.data?.filaments) ?? [];
    const all: Choice[] = [
      ...imported
        .filter((item) => item.kind === kind)
        .map((item) => ({ ref: { source: 'imported' as const, id: item.id }, label: item.name })),
      ...names.map(({ name }) => ({
        ref: { source: 'builtin' as const, vendor: profile?.vendor ?? '', name },
        label: name,
      })),
    ];
    for (const ref of chosen)
      if (!all.some((item) => refKey(item.ref) === refKey(ref)))
        all.push({ ref, label: ref.source === 'builtin' ? ref.name : `#${ref.id}` });
    return all;
  };

  const processes = choices(
    'process',
    QUALITIES.flatMap((quality) => draft.processes[quality] ?? []),
  );
  const filaments = choices(
    'filament',
    draft.materials.map((material) => material.profile),
  );

  const setMaterials = (keys: Set<string>) => {
    const kept = draft.materials.filter((material) => keys.has(refKey(material.profile)));
    const names = new Set(kept.map((material) => material.name));
    for (const choice of filaments) {
      if (!keys.has(refKey(choice.ref)) || kept.some((item) => refKey(item.profile) === refKey(choice.ref))) continue;
      const short = materialName(choice.label);
      const name = names.has(short) ? choice.label : short;
      names.add(name);
      kept.push({ name, profile: choice.ref });
    }
    setDraft({ ...draft, materials: kept.slice(0, MAX_MATERIALS) });
  };

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      onSaved(
        await saveSlicing(printerId, {
          membersMaySlice: maySlice,
          membersAdvanced: advanced,
          ...(setup ? { setup } : {}),
        }),
      );
      setMessage({ status: 'success', text: t('common.saved') });
    } catch (failure) {
      setMessage({ status: 'danger', text: errorText(failure, language) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Form
      className="pr:flex pr:flex-col pr:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <LabeledSwitch isSelected={maySlice} onChange={setMaySlice}>
        {t('slicer.setup.membersMaySlice')}
      </LabeledSwitch>
      <LabeledSwitch isSelected={advanced} onChange={setAdvanced}>
        {t('slicer.setup.membersAdvanced')}
      </LabeledSwitch>
      <MachinePicker draft={draft} machines={machines} imported={imported} onChange={setDraft} />
      <ChoiceSelect
        label={t('slicer.option.curr_bed_type')}
        value={draft.plateType}
        options={PLATE_TYPES.map((value) => ({ value, label: t(`slicer.value.${value}`) }))}
        onChange={(plateType) => setDraft({ ...draft, plateType })}
      />
      {options.isFetching && <Spinner size="sm" />}
      {options.isError && <StatusAlert status="danger" title={errorText(options.error, language)} />}
      {filaments.length > 0 && (
        <div className="pr:flex pr:flex-col pr:gap-2">
          <h4 className="pr:text-sm pr:font-semibold">{t('slicer.setup.materials')}</h4>
          <SelectableCardList
            aria-label={t('slicer.setup.materials')}
            selectionMode="multiple"
            items={filaments}
            getItemId={(item) => refKey(item.ref)}
            getItemTextValue={(item) => item.label}
            renderItem={(item) => <span className="pr:break-words pr:text-sm">{item.label}</span>}
            selectedIds={new Set(draft.materials.map((material) => refKey(material.profile)))}
            onSelectionChange={setMaterials}
            maxHeight="20rem"
          />
        </div>
      )}
      {processes.length > 0 &&
        QUALITIES.map((quality) => (
          <ChoiceSelect
            key={quality}
            label={t(`slicer.setup.process.${quality}`)}
            value={draft.processes[quality] ? refKey(draft.processes[quality]) : ''}
            options={processes.map((item) => ({ value: refKey(item.ref), label: item.label }))}
            onChange={(key) =>
              setDraft({
                ...draft,
                processes: { ...draft.processes, [quality]: processes.find((item) => refKey(item.ref) === key)?.ref },
              })
            }
          />
        ))}
      {!setup && (
        <StatusAlert status="warning" title={t(view.setup ? 'slicer.setup.incomplete' : 'slicer.setup.missing')} />
      )}
      {message && <StatusAlert status={message.status} title={message.text} />}
      <div className="pr:flex pr:justify-end">
        <Button variant="primary" type="submit" isPending={busy} data-cy="printers-slicing-save">
          {t('common.save')}
        </Button>
      </div>
    </Form>
  );
}
