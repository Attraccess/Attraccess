// One project: the plate on the left (on phones on top), the choices beside it, and after slicing the check and print.
import { useEffect, useRef, useState } from 'react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { PlateObject, ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { localized } from '../shared/format';
import { slotName } from '../shared/slotName';
import { ChangedElsewhere } from './ChangedElsewhere';
import { MoreOptions } from './MoreOptions';
import { checkPlate, plateColors } from './plateCheck';
import { PlateObjects } from './PlateObjects';
import { PlatePane, type PlateSide } from './PlatePane';
import type { TakePicture } from './PlateView';
import { ResultPanel } from './ResultPanel';
import { SaveGuard } from './SaveGuard';
import { SimpleChoices } from './SimpleChoices';
import { SliceBar } from './SliceBar';
import { addModel, cancelJob, fetchProject, sliceProject } from './slicerApi';
import { useDraft } from './useDraft';
import { useMeshes } from './useMeshes';
import { useSliceJob } from './useSliceJob';
import { useSliceOutcome } from './useSliceOutcome';

export function ProjectEditor({ project, context }: { project: ProjectView; context: SlicerContext }) {
  const { t, language } = usePrinterTranslations();
  const { draft, change, saved, take, flush, error: saveError } = useDraft(project);
  const { objects, choices } = draft;
  const [meshInfos, setMeshInfos] = useState(project.meshes);
  const { meshes, isLoading, error: meshError } = useMeshes(project, objects);
  const slices = useSliceJob(project, saved);
  const { job } = slices;
  const outcome = useSliceOutcome(job);
  const [selected, setSelected] = useState<string | null>(objects[0]?.id ?? null);
  const [layFlat, setLayFlat] = useState(false);
  const [side, setSide] = useState<PlateSide>('model');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The server refused to slice: the project is another one by now. */
  const [isRefused, setIsRefused] = useState(false);
  const picture = useRef<TakePicture>(null);

  // Changed settings this person may no longer use would have every save and slice refused, with no way to reset them.
  const forbidden = !context.advanced && Object.keys(choices.advanced).length > 0;
  const [advancedRemoved, setAdvancedRemoved] = useState(false);
  useEffect(() => {
    if (!forbidden) return;
    setAdvancedRemoved(true);
    change((current) => ({ choices: { ...current.choices, advanced: {} } }));
  }, [forbidden, change]);

  const check = checkPlate(objects, meshes, context.volume);
  const { pick, colors, refused } = plateColors(objects, meshInfos, context);

  /** A change by the person: what was wrong before may be fixed by it. */
  const edit: typeof change = (patch) => {
    setError(null);
    setIsRefused(false);
    change(patch);
  };
  const setObjects = (next: (current: PlateObject[]) => PlateObject[]) =>
    edit((current) => ({ objects: next(current.objects) }));

  const select = (id: string | null) => {
    if (id !== selected) setLayFlat(false);
    setSelected(id);
  };

  const add = async (file: File) => {
    await flush();
    const next = await addModel(project.printerId, project.id, file);
    // The upload takes a while: what was changed meanwhile stays, only the new model is taken over.
    const added = next.objects.filter((object) => !meshInfos.some((mesh) => mesh.id === object.meshId));
    setMeshInfos(next.meshes);
    setObjects((current) => [...current, ...added]);
    if (added.length > 0) select(added[added.length - 1].id);
  };

  const setOption = (key: string, value: string | number | undefined) =>
    edit((current) => {
      const advanced = { ...current.choices.advanced };
      if (value === undefined) delete advanced[key];
      else advanced[key] = value;
      return { choices: { ...current.choices, advanced } };
    });

  const slice = async () => {
    setBusy(true);
    setError(null);
    try {
      const queued = await sliceProject(project.printerId, project.id, await flush());
      outcome.expect(queued.id);
      await slices.set(queued);
      setSide('layers');
    } catch (failure) {
      if (failure instanceof PrintersApiError && failure.code === 'project_changed') setIsRefused(true);
      else setError(errorText(failure, language));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!job) return;
    await cancelJob(project.printerId, project.id, job.id).catch((failure) => setError(errorText(failure, language)));
    await slices.reload();
  };

  const loadAgain = async () => {
    const view = await fetchProject(project.printerId, project.id);
    if (!take(view)) return;
    setMeshInfos(view.meshes);
    setIsRefused(false);
    select(view.objects[0]?.id ?? null);
    await slices.reload();
  };

  const isSaved = saved.draft === draft;
  const isChanged = isSaved && (isRefused || slices.isForeign);
  const isCurrent = isSaved && !isChanged && slices.isCurrent;
  const result = isCurrent && job?.state === 'done' && job.stats ? { job, stats: job.stats } : null;
  /** What keeps the plate from being sliced. */
  const obstacles = [
    check.misplaced && t(`slicer.problem.${check.misplaced.issue}`, { name: check.misplaced.name }),
    refused && t('slicer.problem.not_offered', { slot: slotName(refused.name, t), type: refused.type ?? '' }),
  ].filter((text) => text !== null);
  const failed = isCurrent && job?.state === 'failed' ? localized(job.error ?? undefined, language) : null;

  return (
    <div className="pr:flex pr:flex-col pr:gap-4 pr:lg:flex-row pr:lg:items-start" data-cy="printers-slicer-editor">
      <SaveGuard isUnsaved={saveError !== null} />
      <PlatePane
        project={project}
        context={context}
        job={job}
        result={result?.stats ?? null}
        side={side}
        onSide={setSide}
        plate={{ objects, meshes, colors, marked: check.marked, selected, layFlat }}
        events={{
          onSelect: select,
          onChange: (next) => {
            // Laying flat is meant once; a later tap selects again.
            setLayFlat(false);
            setObjects((current) => current.map((item) => (item.id === next.id ? next : item)));
          },
        }}
        picture={picture}
        isLoading={isLoading}
        error={meshError}
      />

      <div className="pr:flex pr:min-w-0 pr:flex-col pr:gap-4 pr:lg:w-96">
        {!context.available && <StatusAlert status="warning" title={t('slicer.unavailable')} />}
        {/* A failure is told by its alert below. */}
        <p className="pr:sr-only" role="status">
          {outcome.ended?.state === 'done' && t('slicer.check.ready')}
        </p>
        <div ref={outcome.target} className="pr:flex pr:scroll-mt-4 pr:flex-col pr:gap-4 pr:empty:hidden">
          {result && (
            <ResultPanel
              printerId={project.printerId}
              resourceId={context.resourceId}
              projectId={project.id}
              job={result.job}
              stats={result.stats}
              slots={context.slots}
              picture={picture}
              onOutdated={(reason) => {
                setError(reason);
                void slices.reload();
              }}
            />
          )}
        </div>
        {advancedRemoved && <StatusAlert status="warning" title={t('slicer.prepare.advancedRemoved')} />}

        <PlateObjects
          context={context}
          objects={objects}
          meshInfos={meshInfos}
          meshes={meshes}
          check={check}
          pick={pick}
          selected={selected}
          onSelect={select}
          layFlat={layFlat}
          onLayFlat={setLayFlat}
          onAdd={add}
          onObjects={setObjects}
          onRefused={setError}
          hasResult={!!result}
        />
        <SimpleChoices
          context={context}
          choices={choices}
          overhangs={check.overhangs}
          onChange={(patch) => edit((current) => ({ choices: { ...current.choices, ...patch } }))}
        />
        {context.advanced && (
          <MoreOptions context={context} objects={objects} meshes={meshInfos} choices={choices} onChange={setOption} />
        )}

        <SliceBar
          job={job}
          notice={isChanged && <ChangedElsewhere onReload={loadAgain} />}
          problems={[...new Set([failed, ...obstacles, error].filter((text) => !!text))] as string[]}
          saveError={saveError}
          onSaveAgain={() => void flush().catch(() => undefined)}
          isAgain={!!result}
          isPending={busy}
          isDisabled={obstacles.length > 0 || objects.length === 0 || !context.available || meshes.size === 0}
          onSlice={() => void slice()}
          onCancel={() => void cancel()}
        />
      </div>
    </div>
  );
}
