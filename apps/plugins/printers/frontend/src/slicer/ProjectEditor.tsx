// One file on one printer, as a full page: the plate or the finished slice on the canvas, tools on top of it, the
// settings beside it and what comes next always in reach.
import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { pinned } from '../../../shared/slicer/choices';
import { applicableOptions } from '../../../shared/slicer/options';
import type { PlateObject, ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { useIsMounted } from '../shared/useIsMounted';
import { EditorHeader, QuickHeader, SideSwitch, type EditorSide, type SaveState } from './EditorHeader';
import { EditorLayout, type Room } from './EditorLayout';
import { EditorNotes } from './EditorNotes';
import { LayerView } from './LayerView';
import { MainAction } from './MainAction';
import { Note } from './Note';
import { scaledBy, turnedBy } from './objectEdits';
import { checkPlate, plateColors, plateObstacles } from './plateCheck';
import { goneChoices, nozzleOf, plateSettings } from './plateSettings';
import { PlateTools } from './PlateTools';
import { PlateView, type TakePicture } from './PlateView';
import { PrinterBox } from './PrinterBox';
import { PrinterChooser } from './PrinterChooser';
import { PrinterNotChanged } from './PrinterNotChanged';
import { printObstacle } from './printObstacle';
import { profilesQuery } from './profilesQuery';
import { libraryKey, standingsKey } from './projectCache';
import { ResultPanel } from './ResultPanel';
import { SaveGuard } from './SaveGuard';
import type { PlateTool } from './scene/plateScene';
import { SettingsBody } from './SettingsBody';
import { SheetSummary } from './SheetSummary';
import { isSliceBlocked, sliceProblems } from './sliceBlockers';
import { SlicerPrintDialog } from './SlicerPrintDialog';
import { useChoiceActions } from './useChoiceActions';
import { useDraft, type Draft } from './useDraft';
import { useMeshes } from './useMeshes';
import { usePanelOpen } from './usePanelOpen';
import { usePrinterView } from './usePrinterView';
import { useSliceEnd } from './useSliceEnd';
import { useSlicing } from './useSlicing';
import { useToolpath } from './useToolpath';
import { useUndoKeys } from './useUndoKeys';

/** What the tools cover at the left, for the plate to stand clear of them. */
const TOOLS_WIDTH = 64;
/** What the numbers of a tool cover at the bottom of a phone. */
const NUMBERS_HEIGHT = 210;

export function ProjectEditor({
  project,
  context,
  isOwn,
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
  const navigate = useNavigate();
  const isMounted = useIsMounted();
  const { printerId } = project;
  const [choosing, setChoosing] = useState(false);
  const [switching, setSwitching] = useState(false);
  /** Why the printer chosen last was not changed to. */
  const [stayed, setStayed] = useState<unknown>(null);
  const [isPanelOpen, setPanelOpen] = usePanelOpen();
  const [side, setSide] = useState<EditorSide>('prepare');
  const [isPrinting, setPrinting] = useState(false);
  /** The kept result that was started from here. */
  const [started, setStarted] = useState<number | null>(null);
  const picture = useRef<TakePicture>(null);
  const isLeaving = useRef(false);
  const file = useDraft(project);
  const { draft, meshInfos, saved, flush, upload, isUploading, isForeign } = file;
  const { objects } = draft;
  const { meshes, isLoading, error: meshError } = useMeshes(project, objects);
  const [selected, setSelected] = useState<string | null>(objects[0]?.id ?? null);
  const [tool, setTool] = useState<PlateTool | null>(null);
  const [refusedSize, setRefusedSize] = useState<PlateObject | null>(null);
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
  const choices = context.advanced ? draft.choices : { ...draft.choices, process: null, profileStrength: false };
  const nozzle = nozzleOf(choices, context);
  const profiles = useQuery(profilesQuery(printerId, nozzle.key));
  const check = checkPlate(objects, meshes, nozzle.volume);
  const { pick, colors, refused } = plateColors(objects, meshInfos, context, profiles.data?.filaments);
  const settings = plateSettings({ objects, meshes: meshInfos, choices }, context, profiles.data, pick);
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
  const setObject = (next: PlateObject, step?: string) =>
    setObjects((list) => list.map((item) => (item.id === next.id ? next : item)), step);
  const { actions, letGo } = useChoiceActions({
    context,
    profiles: profiles.data,
    choices: draft.choices,
    onChange: (change) => edit((now) => ({ choices: change(now.choices) })),
    onRefused: setError,
  });
  const undo = () => {
    slicing.clear();
    file.undo();
  };
  const redo = () => {
    slicing.clear();
    file.redo();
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

  const done = current?.state === 'done' ? current : slicing.previous;
  const result = done?.stats ? { job: done, stats: done.stats } : null;
  const isPreview = side === 'preview' && !!result;
  const path = useToolpath(printerId, project.id, result?.job.id ?? null, isPreview);
  const isOutdated = job?.state === 'done' && !current && !slicing.isChanged && !isForeign;
  const obstacles = [...plateObstacles(check, refused, t), ...goneChoices(settings, t)];
  const isStale = slicing.isChanged || isForeign || file.isUnsavable;
  const inUse = meshInfos.filter((item) => objects.some(({ meshId }) => meshId === item.id));

  const fileId = result?.job.fileId ?? null;
  const obstacle = fileId === null ? 'gone' : printObstacle(context.resourceId, printer.view);
  const isStarted = started !== null && started === fileId;
  const toResource = context.resourceId !== null && (
    <Button size="sm" variant="secondary" onPress={() => navigate(`/resources/${context.resourceId}`)}>
      {t('slicer.print.toResource')}
    </Button>
  );
  const isSaved = saved.draft === draft && !isUploading;
  const saveState: SaveState = file.error || isForeign ? 'failed' : isSaved ? 'saved' : 'saving';

  const plate = (room: Room) => (
    // Only hidden behind the layers: slicing takes the picture for the file list from it.
    <div className="pr:absolute pr:inset-0" hidden={isPreview}>
      <PlateView
        volume={nozzle.volume}
        insets={{
          ...room.insets,
          left: TOOLS_WIDTH,
          bottom: room.insets.bottom + (room.isSheet && tool && selected ? NUMBERS_HEIGHT : 0),
        }}
        picture={picture}
        state={{ objects, meshes, colors, marked: check.marked, selected, tool }}
        events={{
          onSelect: select,
          onChange: (next, gesture) => {
            // Laying flat is meant once; a later tap selects again.
            if (tool === 'flat') setTool(null);
            setObject(next, `drag:${gesture}`);
          },
          onTurn: (id, by) => setObjects((list) => list.map((item) => (item.id === id ? turnedBy(item, by) : item))),
          onSize: (id, factor) => {
            const object = objects.find((item) => item.id === id);
            const scale = object && scaledBy(object, factor);
            setRefusedSize(object && !scale ? object : null);
            if (scale) setObject({ ...object, scale });
          },
        }}
      />
      {isLoading && <Spinner className="pr:absolute pr:inset-0 pr:m-auto" />}
      <PlateTools
        room={room}
        objects={objects}
        meshes={meshes}
        colors={colors}
        volume={nozzle.volume}
        check={check}
        selected={selected}
        onSelect={select}
        tool={tool}
        onTool={setTool}
        refusedSize={refusedSize}
        history={{ undo, redo, canUndo: file.canUndo, canRedo: file.canRedo }}
        onAdd={add}
        onObjects={setObjects}
        onRefused={setError}
      />
    </div>
  );

  const selectedObject = objects.find((item) => item.id === selected) ?? null;
  const stateName =
    printer.view && t(printer.view.online ? `state.${printer.view.state ?? 'unknown'}` : 'state.offline');
  const progress = printer.view?.online && printer.view.state === 'printing' ? printer.view.progress : null;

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
            {plate(room)}
            {isPreview && (
              <LayerView
                path={path.data}
                error={path.error}
                volume={nozzle.volume}
                filaments={result.stats.filaments}
                slots={context.slots}
                room={room}
              />
            )}
          </>
        )}
        top={
          <PrinterBox
            name={context.printerName}
            detail={[
              stateName,
              progress !== null && `${Math.round(progress)} %`,
              context.mountedDiameter !== null &&
                t('dialog.nozzle', { size: context.mountedDiameter.toLocaleString(language) }),
            ]
              .filter(Boolean)
              .join(' · ')}
            onChange={() => setChoosing(true)}
            // Another printer would not have the model that is on its way.
            isDisabled={isUploading}
            isPending={switching}
            isFocused={isChanged}
          />
        }
        body={
          isPreview ? (
            <div className="pr:flex pr:flex-col pr:gap-5">
              <ResultPanel
                job={result.job}
                stats={result.stats}
                slots={context.slots}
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
              onObject={(patch) =>
                setObjects((list) => list.map((item) => (item.id === selected ? { ...item, ...patch(item) } : item)))
              }
            />
          )
        }
        summary={<SheetSummary choices={choices} settings={settings} stats={isPreview ? result.stats : null} />}
        foot={
          <div className="pr:flex pr:flex-col pr:gap-3">
            {notes}
            <EditorNotes
              context={context}
              isStale={isStale}
              isUnsavable={file.isUnsavable}
              onReload={loadAgain}
              saveError={file.error}
              onSaveAgain={() => void flush().catch(() => undefined)}
              problems={[
                ...sliceProblems(current, obstacles, slicing.error, language),
                ...[meshError, profiles.data ? null : profiles.error, result ? printer.error : null].flatMap(
                  (failure) => (failure ? [errorText(failure, language)] : []),
                ),
              ]}
              isNewHere={isNewHere}
              outdated={isOutdated ? (job.outdatedReason ?? 'model') : null}
              ignored={usable.ignored}
              withheld={[...withheld, ...(draft.choices.process !== choices.process ? ['process'] : [])]}
              letGo={letGo}
              // A result says in its notes what happened to the colours.
              isColorLost={!result && context.slots.length === 0 && inUse.some((mesh) => mesh.paintColors.length > 0)}
              areColorsDropped={!result && inUse.some((mesh) => mesh.colorsDropped)}
            />
            {/* A failure is told by its note. */}
            <p className="pr:sr-only" role="status">
              {sliceEnd.ended?.state === 'done' && t('slicer.check.ready')}
            </p>
            {result && fileId !== null && !isStarted && (
              <Note status="success">
                {t(isOwn ? 'slicer.check.kept' : 'slicer.check.keptForOwner', { name: context.printerName })}
              </Note>
            )}
            {isStarted && (
              <Note status="info" role="status">
                {t('slicer.print.started')}
                {toResource}
              </Note>
            )}
            <MainAction
              job={job}
              print={
                result && {
                  why: obstacle && t(`slicer.check.cannotStart.${obstacle}`),
                  // After a start its note has the way there already.
                  more: obstacle === 'busy' && !isStarted ? toResource : null,
                  onPress: () => setPrinting(true),
                }
              }
              isAgain={job?.state === 'done' || !!job?.previous}
              mayRetry={current?.state !== 'done' || fileId === null}
              isPending={slicing.busy}
              isDisabled={isSliceBlocked({
                context,
                obstacles,
                objectCount: objects.length,
                meshCount: meshes.size,
                // Before a model is loaded nobody knows whether it fits, and before the profiles are, what it takes.
                isBusy: isUploading || switching || isLoading || !profiles.data || actions.isChangingNozzle,
              })}
              isStale={isStale}
              onSlice={slice}
              onCancel={() => void slicing.cancel()}
            />
          </div>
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
      {isPrinting && fileId !== null && printer.view && context.resourceId !== null && (
        <SlicerPrintDialog
          resourceId={context.resourceId}
          view={printer.view}
          fileId={fileId}
          fileName={project.name}
          onViewChanged={printer.refresh}
          onStarted={() => {
            setStarted(fileId);
            setPrinting(false);
            void client.invalidateQueries({ queryKey: libraryKey });
          }}
          onOutdated={(reason) => {
            setError(reason);
            void slicing.reload();
          }}
          onClose={() => setPrinting(false)}
        />
      )}
    </>
  );
}
