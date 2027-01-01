// One file on one printer, as a full page: the plate or the finished slice on the canvas, tools on top of it, the
// settings beside it and what comes next always in reach.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { pinned } from '../../../shared/slicer/choices';
import { applicableOptions } from '../../../shared/slicer/options';
import type { PlateObject, ProjectView, SliceChoices, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { isRunning } from '../shared/format';
import { useIsMounted } from '../shared/useIsMounted';
import { useStable } from '../shared/useStable';
import { colorNotes } from './colorNotes';
import { EditorHeader } from './EditorHeader';
import { EditorLayout } from './EditorLayout';
import { EditorNotes } from './EditorNotes';
import { EditorPrinter } from './EditorPrinter';
import { LayerView } from './LayerView';
import { PlateArea } from './PlateArea';
import { checkPlate, plateColors, plateObstacles } from './plateCheck';
import { otherMaterial } from './otherMaterial';
import { choiceObstacles, nozzleOf, plateSettings, savableChoices } from './plateSettings';
import type { TakePicture } from './PlateView';
import { PrinterChooser } from './PrinterChooser';
import { PrinterNotChanged } from './PrinterNotChanged';
import { PrintNotes } from './PrintNotes';
import { PrintOrSlice } from './PrintOrSlice';
import { profilesQuery } from './profilesQuery';
import { libraryKey, standingsKey } from './projectCache';
import { QuickHeader } from './QuickHeader';
import { ResultPanel } from './ResultPanel';
import { SaveGuard } from './SaveGuard';
import type { SaveState } from './SaveStatus';
import type { PlateTool } from './scene/plateScene';
import { SettingsBody } from './SettingsBody';
import { SheetSummary } from './SheetSummary';
import { SideSwitch, type EditorSide } from './SideSwitch';
import { isSliceBlocked, sliceProblems } from './sliceBlockers';
import { SlicerPrintDialog } from './SlicerPrintDialog';
import { useChoiceActions } from './useChoiceActions';
import { useDraft, type Draft } from './useDraft';
import { useMeshes } from './useMeshes';
import { usePanelOpen } from './usePanelOpen';
import { usePrinterView } from './usePrinterView';
import { useShownResult } from './useShownResult';
import { useSliceEnd } from './useSliceEnd';
import { useSlicing } from './useSlicing';
import { useUndoKeys } from './useUndoKeys';
import { useUnplaced } from './useUnplaced';

const saveStateOf = (isRefused: boolean, isSaved: boolean): SaveState => {
  if (isRefused) return 'failed';
  return isSaved ? 'saved' : 'saving';
};

export function ProjectEditor({
  project,
  context,
  isOwn,
  owner = null,
  isNewHere,
  isChanged = false,
  backTo,
  notes,
  onPrinter,
}: {
  project: ProjectView;
  context: SlicerContext;
  /** False for a manager who looks at another person's file. */
  isOwn: boolean;
  /** That person's name. */
  owner?: string | null;
  /** The file was used with another printer and never stood on this one. */
  isNewHere: boolean;
  /** The person just changed to this printer. */
  isChanged?: boolean;
  /** The page with all files. */
  backTo: string;
  /** What the page has to say about the printer or the connection. */
  notes?: ReactNode;
  /** Shows the file as it stands on another printer. */
  onPrinter: (printerId: number) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const isMounted = useIsMounted();
  const { printerId } = project;
  const [choosing, setChoosing] = useState(false);
  const [switching, setSwitching] = useState(false);
  /** Why the printer chosen last was not changed to. */
  const [stayed, setStayed] = useState<unknown>(null);
  const [isPanelOpen, setPanelOpen] = usePanelOpen();
  const [side, setSide] = useState<EditorSide>('prepare');
  /** The kept result the print dialog is open for. */
  const [printing, setPrinting] = useState<number | null>(null);
  /** The kept result that was started from here, and what was known of the printer then. */
  const [started, setStarted] = useState<{ fileId: number; view: unknown } | null>(null);
  const picture = useRef<TakePicture>(null);
  const isLeaving = useRef(false);
  const file = useDraft(project);
  const { draft, meshInfos, saved, flush, upload, isUploading, isForeign } = file;
  const { objects } = draft;
  const { meshes, isLoading, error: meshError, retry: loadMeshes } = useMeshes(project, objects);
  const [selected, setSelected] = useState<string | null>(objects[0]?.id ?? null);
  const [tool, setTool] = useState<PlateTool | null>(null);
  const printer = usePrinterView(printerId, context.resourceId);
  const slicing = useSlicing(project, draft, {
    saved,
    flush,
    isAwaiting: file.isAwaiting,
    // Without a model that could not be loaded the picture would show another plate than the one that is sliced.
    takePicture: async () =>
      objects.every((object) => meshes.has(object.meshId)) ? (picture.current?.() ?? null) : null,
    onQueued: (queued) => {
      void client.invalidateQueries({ queryKey: libraryKey });
      sliceEnd.expect(queued.id);
    },
  });
  const { job, current, setError } = slicing;
  const sliceEnd = useSliceEnd(job, current !== null, () => setSide('preview'));

  // Who may not use these settings here slices without them; they stay with the file.
  const choices = useMemo(
    (): SliceChoices =>
      context.advanced ? draft.choices : { ...draft.choices, process: null, profileStrength: false },
    [context.advanced, draft.choices],
  );
  const nozzle = nozzleOf(choices, context);
  const profiles = useQuery(profilesQuery(printerId, nozzle.key));
  const check = checkPlate(objects, meshes, nozzle.volume);
  // Where the parts stand changes nothing about these, so a drag does not work them out again.
  const unplaced = useUnplaced(objects);
  const offered = profiles.data;
  const { pick, colors, refused } = useMemo(
    () => plateColors(unplaced, meshInfos, context, offered?.filaments),
    [unplaced, meshInfos, context, offered],
  );
  const settings = useMemo(
    () => plateSettings({ objects: unplaced, meshes: meshInfos, choices }, context, offered, pick),
    [unplaced, meshInfos, choices, context, offered, pick],
  );
  // Settings this printer cannot use, or the person may not use on it, are named and not applied here.
  const usable = applicableOptions(choices.advanced, nozzle.limits);
  const withheld = context.advanced ? [] : Object.keys(usable.applied);

  /** A change by the person: what was wrong before may be fixed by it. */
  const edit = (patch: (current: Draft) => Partial<Draft>, step?: string) => {
    slicing.clear();
    setSide('prepare');
    file.change(patch, step);
  };
  const setObjects = (next: (current: PlateObject[]) => PlateObject[], step?: string) =>
    edit((now) => ({ objects: next(now.objects) }), step);
  const { actions, letGo } = useChoiceActions({
    context,
    profiles: profiles.data,
    choices: draft.choices,
    onChange: (change) => edit((now) => ({ choices: change(now.choices) })),
    onRefused: setError,
  });
  const onObject = useStable((patch: (object: PlateObject) => Partial<PlateObject>) =>
    setObjects((list) => list.map((item) => (item.id === selected ? { ...item, ...patch(item) } : item))),
  );
  const savable = (next: Draft, now: Draft): Draft => ({
    ...next,
    choices: savableChoices(next.choices, now.choices, context),
  });
  const undo = () => {
    slicing.clear();
    file.undo(savable);
  };
  const redo = () => {
    slicing.clear();
    file.redo(savable);
  };
  useUndoKeys(undo, redo);

  const select = (id: string | null) => {
    if (id !== selected && tool === 'flat') setTool(null);
    setSelected(id);
  };

  const add = async (model: File) => {
    const added = await upload(model);
    if (added.length === 0) return;
    slicing.clear();
    setSide('prepare');
    select(added[added.length - 1].id);
  };

  /** Slices for what is shown, also where the page only proposes it. */
  const slice = () => {
    if (draft.choices.nozzle === null || draft.choices.plate === null)
      file.change((now) => ({ choices: pinned(now.choices, context) }), null);
    void slicing.slice();
  };

  /** Saves first: the other printer shows the file as the server has it. */
  const changePrinter = async (next: number) => {
    setChoosing(false);
    if (next === printerId) return;
    setSwitching(true);
    try {
      await flush();
      void client.invalidateQueries({ queryKey: standingsKey(project.id) });
      // Who left the page while it was saved, or is about to, is not taken back to it.
      if (isMounted() && !isLeaving.current) onPrinter(next);
    } catch (reason) {
      setStayed(reason);
    } finally {
      setSwitching(false);
    }
  };

  const loadAgain = async () => {
    const view = await file.reload();
    slicing.clear();
    select(view.objects[0]?.id ?? null);
    await slicing.reload();
  };

  const { result, fileId, isPreview, path, outdated } = useShownResult(project, {
    job,
    current,
    previous: slicing.previous,
    isElsewhere: slicing.isChanged || isForeign,
    isWanted: side === 'preview',
  });
  const obstacles = [...plateObstacles(check, refused, t), ...choiceObstacles(settings, t)];
  const isStale = slicing.isChanged || isForeign || file.isUnsavable;
  const { resourceId, slots } = context;
  const isSaved = saved.draft === draft && !isUploading;
  const saveState = saveStateOf(!!file.error || isForeign, isSaved);
  const failures = [meshError, profiles.data ? null : profiles.error, result ? printer.error : null];
  const retry = () => {
    loadMeshes();
    if (profiles.isError) void profiles.refetch();
    if (printer.error) void printer.refresh();
  };
  const selectedObject = unplaced.find((item) => item.id === selected) ?? null;
  const isSending = printer.view?.starting === 'sending';
  const isUnderWay = isSending || isRunning(printer.view?.state ?? null);
  // It ended, or never began: what the printer does next is not this print.
  if (started && !isUnderWay && printer.view !== started.view) setStarted(null);
  const startedState = isSending ? 'sending' : 'printing';
  const startedHere = started && started.fileId === fileId ? startedState : null;
  return (
    <>
      <SaveGuard isUnsaved={file.isUnsaved} save={flush} isLeaving={isLeaving} />
      <EditorLayout
        isPanelOpen={isPanelOpen}
        sheetLabel={t(isPreview ? 'slicer.panel.details' : 'slicer.panel.settings')}
        switcher={<SideSwitch side={isPreview ? 'preview' : 'prepare'} hasResult={!!result} onSide={setSide} />}
        quick={
          <QuickHeader
            saveState={saveState}
            printerName={context.printerName}
            isDisabled={isUploading || switching}
            onPrinter={() => setChoosing(true)}
          />
        }
        header={(switcher) => (
          <EditorHeader
            title={project.name}
            backTo={backTo}
            saveState={saveState}
            switcher={switcher}
            isPanelOpen={isPanelOpen}
            onPanel={setPanelOpen}
          />
        )}
        canvas={(room) => (
          <>
            <PlateArea
              room={room}
              volume={nozzle.volume}
              state={{ objects, meshes, colors, selected, tool }}
              check={check}
              picture={picture}
              history={{ undo, redo, canUndo: file.canUndo, canRedo: file.canRedo }}
              isHidden={isPreview}
              isLoading={isLoading}
              onSelect={select}
              onTool={setTool}
              onAdd={add}
              onObjects={setObjects}
              onRefused={setError}
            />
            {isPreview && (
              <LayerView
                path={path.data}
                error={path.error}
                onRetry={() => void path.refetch()}
                volume={nozzle.volume}
                filaments={result.stats.filaments}
                slots={slots}
                room={room}
              />
            )}
          </>
        )}
        top={
          <EditorPrinter
            context={context}
            view={printer.view}
            isUploading={isUploading}
            isSwitching={switching}
            isFocused={isChanged}
            onChange={() => setChoosing(true)}
          />
        }
        body={
          isPreview ? (
            <div className="pr:flex pr:flex-col pr:gap-5">
              <ResultPanel
                job={result.job}
                stats={result.stats}
                slots={slots}
                choices={choices}
                changedCount={Object.keys(usable.applied).length - withheld.length}
                onChange={() => setSide('prepare')}
              />
            </div>
          ) : (
            <SettingsBody
              context={context}
              profiles={profiles.data}
              settings={settings}
              choices={choices}
              actions={actions}
              overhangs={check.overhangs}
              object={selectedObject}
              mesh={meshInfos.find((item) => item.id === selectedObject?.meshId) ?? null}
              pick={pick}
              onObject={onObject}
            />
          )
        }
        summary={<SheetSummary choices={choices} settings={settings} stats={isPreview ? result.stats : null} />}
        notes={
          <EditorNotes
            before={notes}
            context={context}
            isStale={isStale}
            isUnsavable={file.isUnsavable}
            onReload={loadAgain}
            saveError={file.error}
            onSaveAgain={() => void flush().catch(() => undefined)}
            problems={[
              ...sliceProblems(current, obstacles, slicing.error, language),
              ...failures.filter(Boolean).map((failure) => errorText(failure, language)),
            ]}
            onRetry={failures.some(Boolean) ? retry : null}
            onAdd={objects.length === 0 && !isUploading ? add : null}
            isNewHere={isNewHere}
            outdated={outdated}
            ignored={usable.ignored}
            withheld={[...withheld, ...(draft.choices.process !== choices.process ? ['process'] : [])]}
            letGo={letGo}
            {...colorNotes(objects, meshInfos, slots, pick, !!result)}
            other={otherMaterial(result?.stats ?? null, context)}
            owner={owner}
          >
            <PrintNotes
              printerName={context.printerName}
              resourceId={resourceId}
              isKept={fileId !== null}
              started={startedHere}
              start={started}
              isOwn={isOwn}
            />
          </EditorNotes>
        }
        action={
          <>
            {/* A failure is told by its note. */}
            <p className="pr:sr-only" role="status">
              {sliceEnd.ended?.state === 'done' && t('slicer.check.ready')}
            </p>
            <PrintOrSlice
              context={context}
              view={printer.view}
              job={job}
              current={current}
              hasResult={!!result}
              fileId={fileId}
              isStarted={startedHere !== null}
              isPending={slicing.busy}
              isDisabled={isSliceBlocked({
                context,
                obstacles,
                objectCount: objects.length,
                meshCount: meshes.size,
                // Before a model is loaded nobody knows whether it fits, and before the profiles are, what it takes.
                isBusy: [isUploading, switching, isLoading, !profiles.data, actions.isChangingNozzle].some(Boolean),
              })}
              isStale={isStale}
              onPrint={() => setPrinting(fileId)}
              onSlice={slice}
              onCancel={() => void slicing.cancel()}
            />
          </>
        }
      />
      {choosing && (
        <PrinterChooser
          fileId={project.id}
          objects={objects}
          selected={printerId}
          onSelect={(next) => void changePrinter(next)}
          onClose={() => setChoosing(false)}
        />
      )}
      {stayed !== null && <PrinterNotChanged reason={stayed} onReload={loadAgain} onClose={() => setStayed(null)} />}
      {printing !== null && printer.view && resourceId !== null && (
        <SlicerPrintDialog
          resourceId={resourceId}
          view={printer.view}
          fileId={printing}
          isShown={printing === fileId}
          fileName={project.name}
          onViewChanged={printer.refresh}
          onStarted={() => {
            setStarted({ fileId: printing, view: printer.view });
            setPrinting(null);
            void client.invalidateQueries({ queryKey: libraryKey });
          }}
          onOutdated={(reason) => {
            setError(reason);
            void slicing.reload();
          }}
          onClose={() => setPrinting(null)}
        />
      )}
    </>
  );
}
