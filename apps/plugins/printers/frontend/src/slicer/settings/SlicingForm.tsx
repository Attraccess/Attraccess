// The form of one printer's slicing settings.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { MAX_MATERIALS } from '../../../../shared/slicer/limits';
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
import { refreshSlicerOffered } from '../sidebarState';
import { MachinePicker } from './MachinePicker';
import { MaterialPicker } from './MaterialPicker';
import { draftOf, materialName, proposed, refKey, setupOf, type SetupDraft } from './setupDraft';

interface Choice {
  ref: ProfileRef;
  label: string;
}

const SWITCHES = ['membersMaySlice', 'membersAdvanced'] as const;
type Patch = Parameters<typeof saveSlicing>[1];

export function SlicingForm({
  printerId,
  view,
  machines,
  imported,
  listsMissing = false,
  onSaved,
}: {
  printerId: number;
  view: SlicingView;
  machines: MachineProfile[];
  imported: ImportedProfile[];
  /** The slicer does not answer: only the two switches, which need nothing from it. */
  listsMissing?: boolean;
  onSaved: (view: SlicingView) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const [edited, setDraft] = useState<SetupDraft>(() => draftOf(view.setup, view.suggestion));
  /** What is being saved; one change at a time, so a slow setup cannot overwrite a switch. */
  const [saving, setSaving] = useState<Patch | null>(null);
  const [message, setMessage] = useState<{ status: 'success' | 'danger'; text: string } | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const profile = machines.find((item) => item.vendor === edited.vendor && item.name === edited.machine);
  const options = useQuery({
    queryKey: ['printers', 'slicer-options', profile?.vendor, profile?.name],
    queryFn: () => fetchMachineOptions(profile?.vendor ?? '', profile?.name ?? ''),
    enabled: !!profile,
  });
  const draft = profile && options.data ? proposed(edited, profile, options.data) : edited;
  const chosenMaterials = draft.materials ?? [];
  const isGone = (ref: ProfileRef | undefined) =>
    ref?.source === 'imported' && !imported.some((item) => item.id === ref.id);
  /** An imported profile that is chosen was deleted since. */
  const gone =
    (draft.importedMachine !== null && isGone({ source: 'imported', id: draft.importedMachine })) ||
    QUALITIES.some((quality) => isGone(draft.processes[quality])) ||
    chosenMaterials.some((material) => isGone(material.profile));
  const setup = gone ? null : setupOf(draft);

  /** The profiles of one kind: built-in ones of the printer, imported ones and whatever is already chosen. */
  const choices = (kind: 'process' | 'filament', chosen: { ref: ProfileRef; name?: string }[]): Choice[] => {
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
    for (const { ref, name } of chosen) {
      if (all.some((item) => refKey(item.ref) === refKey(ref))) continue;
      const unavailable = name ? t('slicer.setup.goneNamed', { name }) : t('slicer.setup.gone');
      all.push({ ref, label: ref.source === 'builtin' ? ref.name : unavailable });
    }
    return all;
  };

  const processes = choices(
    'process',
    QUALITIES.flatMap((quality) => draft.processes[quality] ?? []).map((ref) => ({ ref })),
  );
  const filaments = choices(
    'filament',
    chosenMaterials.map((material) => ({ ref: material.profile, name: material.name })),
  );

  const change = (next: SetupDraft) => {
    setMessage(null);
    setDraft(next);
  };

  const setMaterials = (keys: Set<string>) => {
    const kept = chosenMaterials.filter((material) => keys.has(refKey(material.profile)));
    const names = new Set(kept.map((material) => material.name));
    for (const choice of filaments) {
      if (!keys.has(refKey(choice.ref)) || kept.some((item) => refKey(item.profile) === refKey(choice.ref))) continue;
      const short = materialName(choice.label);
      const name = names.has(short) ? choice.label : short;
      names.add(name);
      kept.push({ name, profile: choice.ref });
    }
    change({ ...draft, materials: kept.slice(0, MAX_MATERIALS) });
  };

  const save = async (patch: Patch) => {
    if (saving) return;
    const isSetup = 'setup' in patch;
    setSaving(patch);
    setMessage(null);
    setSwitchError(null);
    try {
      onSaved(await saveSlicing(printerId, patch));
      void refreshSlicerOffered();
      if (isSetup) setMessage({ status: 'success', text: t('common.saved') });
    } catch (failure) {
      const text = errorText(failure, language);
      if (isSetup) setMessage({ status: 'danger', text });
      else setSwitchError(text);
    } finally {
      setSaving(null);
    }
  };
  const shown = { ...view, ...saving };

  return (
    <Form
      className="pr:flex pr:flex-col pr:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (setup) void save({ setup });
      }}
    >
      {SWITCHES.map((key) => (
        <LabeledSwitch
          key={key}
          isSelected={shown[key]}
          // Not disabled, which would take the focus from the switch just pressed.
          isReadOnly={saving !== null}
          onChange={(selected) => void save({ [key]: selected })}
        >
          <span>{t(`slicer.setup.${key}`)}</span>
          {saving && key in saving && <Spinner size="sm" aria-label={t('common.saving')} />}
        </LabeledSwitch>
      ))}
      {switchError && <StatusAlert role="alert" status="danger" title={switchError} />}
      {listsMissing ? null : (
        <>
          <MachinePicker draft={draft} machines={machines} imported={imported} onChange={change} />
          <ChoiceSelect
            label={t('slicer.option.curr_bed_type')}
            value={draft.plateType}
            options={PLATE_TYPES.map((value) => ({ value, label: t(`slicer.value.${value}`) }))}
            onChange={(plateType) => change({ ...draft, plateType })}
          />
          {options.isFetching && <Spinner size="sm" />}
          {options.isError && <StatusAlert role="alert" status="danger" title={errorText(options.error, language)} />}
          {filaments.length > 0 && (
            <MaterialPicker
              // Another printer model starts with a fresh search and order.
              key={profile?.name ?? ''}
              choices={filaments.map((item) => ({ id: refKey(item.ref), label: item.label }))}
              selected={new Set(chosenMaterials.map((material) => refKey(material.profile)))}
              onChange={setMaterials}
            />
          )}
          {processes.length > 0 &&
            QUALITIES.map((quality) => (
              <ChoiceSelect
                key={quality}
                label={t(`slicer.setup.process.${quality}`)}
                value={draft.processes[quality] ? refKey(draft.processes[quality]) : ''}
                options={processes.map((item) => ({ value: refKey(item.ref), label: item.label }))}
                onChange={(key) =>
                  change({
                    ...draft,
                    processes: {
                      ...draft.processes,
                      [quality]: processes.find((item) => refKey(item.ref) === key)?.ref,
                    },
                  })
                }
              />
            ))}
          {gone && <StatusAlert role="alert" status="warning" title={t('slicer.setup.goneWarning')} />}
          {!gone && !setup && (
            <StatusAlert
              role="alert"
              status="warning"
              title={t(view.setup ? 'slicer.setup.incomplete' : 'slicer.setup.missing')}
            />
          )}
          {message && (
            <StatusAlert
              role={message.status === 'danger' ? 'alert' : undefined}
              status={message.status}
              title={message.text}
            />
          )}
          <div className="pr:flex pr:justify-end">
            <Button
              variant="primary"
              type="submit"
              isPending={!!saving && 'setup' in saving}
              isDisabled={!setup || saving !== null}
              data-cy="printers-slicing-save"
            >
              {t('common.save')}
            </Button>
          </div>
        </>
      )}
    </Form>
  );
}
