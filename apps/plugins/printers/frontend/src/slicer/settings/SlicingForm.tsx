// The form of one printer's slicing settings.
import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Form, Spinner } from '@heroui/react';
import { Button, LabeledSwitch, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { PLATE_TYPES, type PlateType } from '../../../../shared/slicer/options';
import { profileKey, QUALITIES } from '../../../../shared/slicer/types';
import { usePrinterTranslations } from '../../i18n';
import { ChoiceSelect } from '../../shared/ChoiceSelect';
import { errorText } from '../../shared/errorText';
import {
  fetchMachineOptions,
  saveSlicing,
  type ImportedProfile,
  type MachineOptions,
  type MachineProfile,
  type SlicingView,
} from '../slicerApi';
import { refreshSlicerOffered } from '../sidebarState';
import { MachinePicker } from './MachinePicker';
import { MaterialPicker } from './MaterialPicker';
import { OfferPicker } from './OfferPicker';
import { QualityProfiles } from './QualityProfiles';
import { draftOf, proposed, setupOf, type SetupDraft } from './setupDraft';

const SWITCHES = ['membersMaySlice', 'membersAdvanced'] as const;
type Patch = Parameters<typeof saveSlicing>[1];

/** A printing profile was chosen that does not fit its nozzle any more, or is gone. */
const isProcessLost = (draft: SetupDraft, options: ReadonlyMap<string, MachineOptions | undefined>) =>
  [...options].some(
    ([nozzle, known]) =>
      known &&
      QUALITIES.some((quality) => {
        const ref = draft.processes[nozzle]?.[quality];
        return ref && !known.processes.some((item) => item.key === profileKey(ref));
      }),
  );

/** Why the setup cannot be saved as it is. */
function SetupProblem({ isGone, isIncomplete, isSetUp }: { isGone: boolean; isIncomplete: boolean; isSetUp: boolean }) {
  const { t } = usePrinterTranslations();
  if (isGone) return <StatusAlert role="alert" status="warning" title={t('slicer.setup.goneWarning')} />;
  if (!isIncomplete) return null;
  return (
    <StatusAlert
      role="alert"
      status="warning"
      title={t(isSetUp ? 'slicer.setup.incomplete' : 'slicer.setup.missing')}
    />
  );
}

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
  const [edited, setDraft] = useState<SetupDraft>(() => draftOf(view.setup, machines, view.suggestion));
  /** What is being saved; one change at a time, so a slow setup cannot overwrite a switch. */
  const [saving, setSaving] = useState<Patch | null>(null);
  const [message, setMessage] = useState<{ status: 'success' | 'danger'; text: string } | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const nozzleKeys = edited.machines.map(profileKey);
  const answers = useQueries({
    queries: edited.machines.map((machine) => ({
      queryKey: ['printers', 'slicer-options', profileKey(machine)],
      queryFn: () => fetchMachineOptions(machine),
      enabled: !listsMissing,
    })),
  });
  const options = new Map(nozzleKeys.map((key, index) => [key, answers[index]?.data]));
  const isRead = answers.every((answer) => answer.data);
  const failure = answers.find((answer) => answer.error)?.error;
  const draft = proposed(edited, options);

  /** The filaments that fit any of the nozzles, and those chosen that fit none of them any more. */
  const names = new Map([...options.values()].flatMap((known) => (known?.filaments ?? []).map((f) => [f.key, f.name])));
  const filaments = [...names].map(([id, label]) => ({ id, label }));
  const lost = isRead ? (draft.filaments ?? []).filter((key) => !names.has(key)) : [];
  for (const id of lost)
    filaments.push({
      id,
      label: id.startsWith('imported:') ? t('slicer.setup.gone') : t('slicer.setup.goneNamed', { name: id }),
    });
  /** A chosen profile was deleted, or does not fit any more. */
  const gone =
    lost.length > 0 ||
    isProcessLost(draft, options) ||
    draft.machines.some((ref) => ref.source === 'imported' && !imported.some((item) => item.id === ref.id));
  const setup = gone ? null : setupOf(draft);
  const sizeOf = (key: string) =>
    t('slicer.setup.nozzleSize', { size: (options.get(key)?.diameter ?? 0).toLocaleString(language) });

  /** Where a choice of filaments starts: those the printer profile of the usual nozzle names. */
  const usualFilaments = () => (options.get(draft.nozzle ?? '')?.usualFilaments ?? []).filter((key) => names.has(key));

  const change = (next: SetupDraft) => {
    setMessage(null);
    setDraft(next);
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

  if (view.hasTwoNozzles && !view.setup) return <StatusAlert status="accent" title={t('slicer.setup.twoNozzles')} />;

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
          <OfferPicker<PlateType>
            label={t('slicer.setup.plates')}
            usualLabel={t('slicer.setup.usualPlate')}
            items={PLATE_TYPES.map((value) => ({ value, label: t(`slicer.value.${value}`) }))}
            offered={draft.plates}
            usual={draft.plate}
            onChange={(plates, plate) => change({ ...draft, plates, plate: plate ?? draft.plate })}
            dataCy="printers-slicing-plates"
          />
          {answers.some((answer) => answer.isFetching) && <Spinner size="sm" />}
          {failure && <StatusAlert role="alert" status="danger" title={errorText(failure, language)} />}
          <ChoiceSelect
            label={t('slicer.setup.filaments')}
            value={draft.filaments ? 'selected' : 'all'}
            options={(['all', 'selected'] as const).map((value) => ({
              value,
              label: t(`slicer.setup.filamentsOffered.${value}`),
            }))}
            onChange={(value) => change({ ...draft, filaments: value === 'all' ? null : usualFilaments() })}
            dataCy="printers-slicing-filaments"
          />
          {draft.filaments && filaments.length > 0 && (
            <MaterialPicker
              // Another printer model starts with a fresh search and order.
              key={draft.model ?? ''}
              choices={filaments}
              selected={new Set(draft.filaments)}
              onChange={(keys) => change({ ...draft, filaments: [...keys] })}
            />
          )}
          {nozzleKeys.map((key) => {
            const known = options.get(key);
            return (
              known && (
                <QualityProfiles
                  key={key}
                  title={t('slicer.setup.qualityProfiles', { nozzle: sizeOf(key) })}
                  options={known}
                  chosen={draft.processes[key] ?? {}}
                  onChange={(chosen) => change({ ...draft, processes: { ...draft.processes, [key]: chosen } })}
                />
              )
            );
          })}
          <SetupProblem
            isGone={gone}
            isIncomplete={!setup && !failure && (isRead || draft.machines.length === 0)}
            isSetUp={!!view.setup}
          />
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
