// One project: the plate on the left (on phones on top), the choices beside it, and after slicing the check and print.
import { useRef, useState, type CSSProperties } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { applicableOptions } from '../../../shared/slicer/options';
import type { PlateObject, ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { MoreOptions } from './MoreOptions';
import { checkPlate, plateColors, plateObstacles } from './plateCheck';
import { PlateObjects } from './PlateObjects';
import { PrinterChooser } from './PrinterChooser';
import { PrinterBox } from './PrinterBox';
import { PrinterNotChanged } from './PrinterNotChanged';
import { ProjectNotes } from './ProjectNotes';
import { libraryKey, standingsKey } from './projectCache';
import { PlatePane, type PlateSide } from './PlatePane';
import type { TakePicture } from './PlateView';
import { ResultPanel } from './ResultPanel';
import { SaveGuard } from './SaveGuard';
import { SimpleChoices } from './SimpleChoices';
import { SliceBar } from './SliceBar';
import { isSliceBlocked, sliceProblems } from './sliceBlockers';
import { SlicerWarnings } from './SlicerWarnings';
import { useIsMounted } from '../shared/useIsMounted';
import { useDraft } from './useDraft';
import { useMeshes } from './useMeshes';
import { useSliceOutcome } from './useSliceOutcome';
import { useSlicing } from './useSlicing';

export function ProjectEditor({
  project,
  context,
  isOwn,
  isNewHere,
  isChanged = false,
  onPrinter,
}: {
  project: ProjectView;
  context: SlicerContext;
  /** The file is the person's own, not another one's that they manage. */
  isOwn: boolean;
  /** The file was used with another printer and never stood on this one. */
  isNewHere: boolean;
  /** The person just changed to this printer. */
  isChanged?: boolean;
  /** Shows the file as it stands on another printer. */
  onPrinter: (printerId: number) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const isMounted = useIsMounted();
  const [choosing, setChoosing] = useState(false);
  const [switching, setSwitching] = useState(false);
  /** Why the printer chosen last was not changed to. */
  const [stayed, setStayed] = useState<unknown>(null);
  const [barHeight, setBarHeight] = useState(0);
  const picture = useRef<TakePicture>(null);
  const isLeaving = useRef(false);
  const {
    draft,
    meshInfos,
    change,
    saved,
    reload,
    flush,
    upload,
    isUploading,
    isAwaiting,
    isUnsaved,
    isForeign,
    error: saveError,
    isUnsavable,
  } = useDraft(project);
  const { objects, choices } = draft;
  const { meshes, isLoading, error: meshError } = useMeshes(project, objects);
  const [selected, setSelected] = useState<string | null>(objects[0]?.id ?? null);
  const [layFlat, setLayFlat] = useState(false);
  const [side, setSide] = useState<PlateSide>('model');
  const slicing = useSlicing(project, draft, {
    saved,
    flush,
    isAwaiting,
    // Without a model that could not be loaded the picture would show another plate than the one that is sliced.
    takePicture: async () =>
      objects.every((object) => meshes.has(object.meshId)) ? (picture.current?.() ?? null) : null,
    onQueued: (queued) => {
      void client.invalidateQueries({ queryKey: libraryKey });
      outcome.expect(queued.id);
      setSide('layers');
    },
  });
  const { job, current, setError } = slicing;
  const outcome = useSliceOutcome(job, current !== null);

  // Settings this printer cannot use, or the person may not use on it, stay with the file; they are named and not
  // applied here.
  const usable = applicableOptions(choices.advanced, context.limits);
  const withheld = context.advanced ? [] : Object.keys(usable.applied);

  const check = checkPlate(objects, meshes, context.volume);
  const { pick, colors, refused } = plateColors(objects, meshInfos, context);

  /** A change by the person: what was wrong before may be fixed by it. */
  const edit: typeof change = (patch) => {
    slicing.clear();
    change(patch);
  };
  const setObjects = (next: (current: PlateObject[]) => PlateObject[]) =>
    edit((current) => ({ objects: next(current.objects) }));

  const select = (id: string | null) => {
    if (id !== selected) setLayFlat(false);
    setSelected(id);
  };

  const add = async (file: File) => {
    const added = await upload(file);
    if (added.length === 0) return;
    slicing.clear();
    select(added[added.length - 1].id);
  };

  const setOption = (key: string, value: string | number | undefined) =>
    edit((current) => {
      const advanced = { ...current.choices.advanced };
      if (value === undefined) delete advanced[key];
      else advanced[key] = value;
      return { choices: { ...current.choices, advanced } };
    });

  /** Saves first: the other printer shows the file as the server has it. */
  const changePrinter = async (printerId: number) => {
    setChoosing(false);
    if (printerId === project.printerId) return;
    setSwitching(true);
    try {
      await flush();
      void client.invalidateQueries({ queryKey: standingsKey(project.id) });
      // Who left the page while it was saved, or is about to, is not taken back to it.
      if (isMounted() && !isLeaving.current) onPrinter(printerId);
    } catch (reason) {
      setStayed(reason);
    } finally {
      setSwitching(false);
    }
  };

  const loadAgain = async () => {
    const view = await reload();
    slicing.clear();
    select(view.objects[0]?.id ?? null);
    await slicing.reload();
  };

  const done = current?.state === 'done' ? current : slicing.previous;
  const result = done?.stats ? { job: done, stats: done.stats } : null;
  const isOutdated = job?.state === 'done' && !current && !slicing.isChanged && !isForeign;
  const obstacles = plateObstacles(check, refused, t);

  return (
    <div
      // What the keyboard focuses is scrolled clear of the bar that stays at the bottom of the screen.
      className="pr:flex pr:flex-col pr:gap-4 pr:xl:flex-row pr:xl:items-start pr:[&_:not([data-slice-bar]_*)]:scroll-mb-[calc(var(--pr-slice-bar)+1.5rem)]"
      style={{ '--pr-slice-bar': `${barHeight}px` } as CSSProperties}
      data-cy="printers-slicer-editor"
    >
      <SaveGuard isUnsaved={isUnsaved} save={flush} isLeaving={isLeaving} />
      <PlatePane
        project={project}
        context={context}
        job={result?.job ?? job}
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

      <div className="pr:flex pr:min-w-0 pr:flex-col pr:gap-4 pr:xl:w-96">
        {/* Another printer would not have the model that is on its way. */}
        <PrinterBox
          name={context.printerName}
          onChange={() => setChoosing(true)}
          isDisabled={isUploading}
          isPending={switching}
          isFocused={isChanged}
        />
        <SlicerWarnings context={context} />
        {/* A failure is told by its alert below. */}
        <p className="pr:sr-only" role="status">
          {outcome.ended?.state === 'done' && t('slicer.check.ready')}
        </p>
        {/* Scrolled to with room above it for the printer. */}
        <div ref={outcome.target} className="pr:flex pr:scroll-mt-28 pr:flex-col pr:gap-4 pr:empty:hidden">
          {result && (
            <ResultPanel
              printerId={project.printerId}
              printerName={context.printerName}
              resourceId={context.resourceId}
              job={result.job}
              stats={result.stats}
              slots={context.slots}
              isOwn={isOwn}
              onOutdated={(reason) => {
                setError(reason);
                void slicing.reload();
              }}
            />
          )}
        </div>
        {choosing && (
          <PrinterChooser
            fileId={project.id}
            objects={objects}
            selected={project.printerId}
            onSelect={(printerId) => void changePrinter(printerId)}
            onClose={() => setChoosing(false)}
          />
        )}
        {stayed !== null && <PrinterNotChanged reason={stayed} onReload={loadAgain} onClose={() => setStayed(null)} />}
        <ProjectNotes
          printerName={context.printerName}
          isNewHere={isNewHere}
          outdated={isOutdated ? (job.outdatedReason ?? 'model') : null}
          ignored={usable.ignored}
          withheld={withheld}
        />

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
          isChanged={slicing.isChanged || isForeign}
          isUnsavable={isUnsavable}
          onReload={loadAgain}
          problems={sliceProblems(current, obstacles, slicing.error, language)}
          saveError={saveError}
          onSaveAgain={() => void flush().catch(() => undefined)}
          isAgain={job?.state === 'done' || !!job?.previous}
          hasResult={!!result}
          printerName={context.printerName}
          isPending={slicing.busy}
          isDisabled={isSliceBlocked({
            context,
            obstacles,
            objectCount: objects.length,
            meshCount: meshes.size,
            // Before a model is loaded nobody knows whether it fits.
            isBusy: isUploading || switching || isLoading,
          })}
          onSlice={() => void slicing.slice()}
          onCancel={() => void slicing.cancel()}
          onHeight={setBarHeight}
        />
      </div>
    </div>
  );
}
