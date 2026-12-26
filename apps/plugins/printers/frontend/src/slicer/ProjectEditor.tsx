// One project: the plate on the left (on phones on top), the choices beside it, and after slicing the check and print.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Spinner, Tabs } from '@heroui/react';
import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { LayoutGridIcon, ScissorsIcon } from 'lucide-react';
import { slotPicker } from '../../../shared/slicer/colors';
import {
  arrange,
  boundsOf,
  footprint,
  freeSpots,
  onBed,
  placedPositions,
  placementIssue,
  type Rect,
} from '../../../shared/slicer/geometry';
import type { PlateObject, ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { localized } from '../shared/format';
import { ColorChoices } from './ColorChoices';
import { LayerView } from './LayerView';
import { ModelButton } from './ModelButton';
import { MoreOptions } from './MoreOptions';
import { ObjectControls } from './ObjectControls';
import { PlateView, type TakePicture } from './PlateView';
import { ResultPanel } from './ResultPanel';
import { hasOverhangs, placedSize } from './scene/meshData';
import { SimpleChoices } from './SimpleChoices';
import { addModel, cancelJob, sliceProject } from './slicerApi';
import { useDraft } from './useDraft';
import { useMeshes } from './useMeshes';
import { useSliceOutcome } from './useSliceOutcome';
import { isQueued, useSliceJob } from './useSliceJob';

/** A model without a colour of its own, on a printer that names none. */
const PLAIN = '#8fa3b8';

export function ProjectEditor({ project: initial, context }: { project: ProjectView; context: SlicerContext }) {
  const { t, language } = usePrinterTranslations();
  const [project, setProject] = useState(initial);
  const { draft, change, replace, flush, error: saveError } = useDraft(initial);
  const { meshes, error: meshError } = useMeshes(project);
  const { job, set: setJob, reload } = useSliceJob(initial);
  const [selected, setSelected] = useState<string | null>(initial.objects[0]?.id ?? null);
  const [layFlat, setLayFlat] = useState(false);
  const [view, setView] = useState<'model' | 'layers'>('model');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The plate and choices the shown result was made from; a change makes it outdated. */
  const [slicedDraft, setSlicedDraft] = useState(() => JSON.stringify(draft));
  const picture = useRef<TakePicture>(null);
  const outcome = useSliceOutcome(job);
  const { objects, choices } = draft;

  // Changed settings this person may no longer use would have every save and slice refused, with no way to reset them.
  const forbidden = !context.advanced && Object.keys(choices.advanced).length > 0;
  const [advancedRemoved, setAdvancedRemoved] = useState(false);
  useEffect(() => {
    if (!forbidden) return;
    setAdvancedRemoved(true);
    change((current) => ({ choices: { ...current.choices, advanced: {} } }));
  }, [forbidden, change]);

  const meshInfo = (object: PlateObject) => project.meshes.find((mesh) => mesh.id === object.meshId);
  const object = objects.find((item) => item.id === selected) ?? null;
  const mesh = object ? meshes.get(object.meshId) : undefined;
  const selectedInfo = object ? meshInfo(object) : undefined;

  const loaded = objects.filter((item) => meshes.has(item.meshId));
  const marked = new Set<string>();
  const taken: Rect[] = [];
  let problem: string | null = null;
  for (const item of loaded) {
    const source = meshes.get(item.meshId);
    if (!source) continue;
    const bounds = boundsOf(placedPositions(source.positions, item));
    taken.push(footprint(bounds));
    const issue = placementIssue(bounds, context.volume);
    if (issue) {
      marked.add(item.id);
      problem ??= t(`slicer.problem.${issue}`, { name: item.name });
    }
  }
  const overhangs = useMemo(
    () =>
      objects.some((item) => {
        const source = meshes.get(item.meshId);
        return !!source && hasOverhangs(source, item);
      }),
    // The map is built anew on every render; its size says when another mesh has arrived.
    [objects, meshes.size],
  );

  const pick = slotPicker(objects, (id) => project.meshes.find((entry) => entry.id === id), context.slots);
  const colorsOf = (item: PlateObject): string[] => {
    const info = meshInfo(item);
    const slotColor = (slot: number | null, color: string | null) => {
      if (context.slots.length === 0) return context.spool?.color ?? color ?? PLAIN;
      const number = pick(slot, color);
      return context.slots.find((entry) => entry.slot === number)?.color ?? color ?? PLAIN;
    };
    const base = slotColor(item.slot, info?.color ?? null);
    const painted = (info?.paintColors ?? []).map((color, index) =>
      // Without a changer everything prints in one material.
      context.slots.length === 0 ? base : slotColor(item.paintSlots[index] ?? null, color),
    );
    return [base, ...painted];
  };

  /** A change by the person: what was wrong before may be fixed by it. */
  const edit: typeof change = (patch) => {
    setError(null);
    change(patch);
  };
  const setObjects = (next: (current: PlateObject[]) => PlateObject[]) =>
    edit((current) => ({ objects: next(current.objects) }));
  const changeObject = (next: PlateObject) =>
    setObjects((current) => current.map((item) => (item.id === next.id ? next : item)));

  const arrangeAll = (list: PlateObject[]): PlateObject[] => {
    const sizes = list.map((item): [number, number] => {
      const source = meshes.get(item.meshId);
      const size = source ? placedSize(source, item) : [0, 0, 0];
      return [size[0], size[1]];
    });
    const places = arrange(sizes, context.volume);
    if (!places) {
      setError(t('slicer.prepare.noRoom'));
      return list;
    }
    return list.map((item, index) => ({ ...item, x: places[index][0], y: places[index][1] }));
  };

  const select = (id: string | null) => {
    if (id !== selected) setLayFlat(false);
    setSelected(id);
  };

  const copy = () => {
    if (!object || !mesh) return;
    const [width, depth] = placedSize(mesh, object);
    const [[x, y]] = freeSpots([[width, depth]], context.volume, taken);
    // Without a free spot it names one off the plate.
    if (
      !onBed({ minX: x - width / 2, minY: y - depth / 2, maxX: x + width / 2, maxY: y + depth / 2 }, context.volume)
    ) {
      setError(t('slicer.prepare.noCopyRoom'));
      return;
    }
    const next = { ...object, id: crypto.randomUUID(), x, y };
    setObjects((current) => [...current, next]);
    select(next.id);
  };

  const add = async (file: File) => {
    await flush();
    const next = await addModel(project.printerId, project.id, file);
    setProject(next);
    replace(next);
    setError(null);
    select(next.objects[next.objects.length - 1]?.id ?? null);
  };

  const slice = async () => {
    setBusy(true);
    setError(null);
    try {
      await flush();
      const queued = await sliceProject(project.printerId, project.id);
      setSlicedDraft(JSON.stringify(draft));
      outcome.expect(queued.id);
      setJob(queued);
      setView('layers');
    } catch (failure) {
      setError(errorText(failure, language));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!job) return;
    await cancelJob(project.printerId, project.id, job.id).catch((failure) => setError(errorText(failure, language)));
    await reload();
  };

  const queued = isQueued(job);
  const current = JSON.stringify(draft) === slicedDraft;
  const result = current && job?.state === 'done' && !job.outdated && job.stats ? { job, stats: job.stats } : null;
  const showLayers = view === 'layers' && !!result;
  // The tabs stay when a change outdates the result: without them the plate would jump from under a drag.
  const tabs = job?.state === 'done' && !!job.stats;

  return (
    <div className="pr:flex pr:flex-col pr:gap-4 pr:lg:flex-row pr:lg:items-start" data-cy="printers-slicer-editor">
      <div className="pr:flex pr:min-w-0 pr:flex-col pr:gap-2 pr:lg:sticky pr:lg:top-4 pr:lg:flex-1">
        {tabs && (
          <Tabs
            selectedKey={showLayers ? 'layers' : 'model'}
            disabledKeys={result ? [] : ['layers']}
            onSelectionChange={(key) => setView(key as 'model' | 'layers')}
          >
            <Tabs.ListContainer>
              <Tabs.List aria-label={t('slicer.check.view')}>
                <Tabs.Tab id="model">
                  {t('slicer.check.model')}
                  <Tabs.Indicator />
                </Tabs.Tab>
                <Tabs.Tab id="layers">
                  {t('slicer.check.layersTab')}
                  <Tabs.Indicator />
                </Tabs.Tab>
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>
        )}
        <Card>
          <Card.Content>
            {/* The height sits inside: the card's content flexes and ignores one of its own. */}
            <div className="pr:h-[45vh] pr:min-h-64 pr:lg:h-[70vh]">
              {showLayers && (
                <LayerView
                  printerId={project.printerId}
                  projectId={project.id}
                  jobId={result.job.id}
                  volume={context.volume}
                  filaments={result.stats.filaments}
                />
              )}
              {/* Only hidden behind the layers: saving takes the preview picture from it. */}
              <div className="pr:h-full" hidden={showLayers}>
                <PlateView
                  volume={context.volume}
                  picture={picture}
                  state={{
                    objects,
                    meshes,
                    colors: new Map(objects.map((item) => [item.id, colorsOf(item)])),
                    marked,
                    selected,
                    layFlat,
                  }}
                  events={{
                    onSelect: select,
                    onChange: (next) => {
                      // Laying flat is meant once; a later tap selects again.
                      setLayFlat(false);
                      changeObject(next);
                    },
                  }}
                />
              </div>
            </div>
          </Card.Content>
        </Card>
        {!showLayers && <p className="pr:text-xs pr:text-muted">{t('slicer.prepare.gestures')}</p>}
        {meshes.size < project.meshes.length && !meshError && <Spinner />}
        {meshError && <StatusAlert status="danger" title={errorText(meshError, language)} />}
      </div>

      <div className="pr:flex pr:min-w-0 pr:flex-col pr:gap-4 pr:lg:w-96">
        {!context.available && <StatusAlert status="warning" title={t('slicer.unavailable')} />}
        <p className="pr:sr-only" role="status">
          {outcome.ended?.state === 'done' && t('slicer.check.ready')}
          {outcome.ended?.state === 'failed' && localized(outcome.ended.error ?? undefined, language)}
        </p>
        <div ref={outcome.target} className="pr:flex pr:scroll-mt-4 pr:flex-col pr:gap-4 pr:empty:hidden">
          {result && (
            <ResultPanel
              printerId={project.printerId}
              resourceId={context.resourceId}
              projectId={project.id}
              job={result.job}
              stats={result.stats}
              picture={picture}
              onOutdated={(reason) => {
                setError(reason);
                void reload();
              }}
            />
          )}
        </div>
        {advancedRemoved && <StatusAlert status="warning" title={t('slicer.prepare.advancedRemoved')} />}

        <div className="pr:flex pr:flex-wrap pr:gap-2">
          <ModelButton label={t('slicer.prepare.add')} onFile={add} />
          <Button variant="secondary" onPress={() => setObjects(arrangeAll)} isDisabled={objects.length < 2}>
            <LayoutGridIcon className="pr:size-4" /> {t('slicer.prepare.arrange')}
          </Button>
        </div>
        {objects.length > 0 && (
          <SelectableCardList
            aria-label={t('slicer.prepare.objects')}
            selectionMode="single"
            selectedId={selected}
            items={objects}
            getItemId={(item) => item.id}
            getItemTextValue={(item) => item.name}
            maxHeight="12rem"
            renderItem={(item) => (
              <>
                <span className="pr:break-all pr:font-medium">{item.name}</span>
                {marked.has(item.id) && (
                  <span className="pr:text-xs pr:text-danger">{t('slicer.prepare.outside')}</span>
                )}
              </>
            )}
            onSelectionChange={(next) => select(next === null ? null : String(next))}
          />
        )}
        {object && mesh && (
          <ObjectControls
            object={object}
            size={placedSize(mesh, object)}
            layFlat={layFlat}
            onLayFlat={setLayFlat}
            onChange={changeObject}
            onCopy={copy}
            onDelete={() => {
              setObjects((list) => list.filter((item) => item.id !== object.id));
              select(null);
            }}
          />
        )}
        {object && selectedInfo && context.slots.length > 0 && (
          <ColorChoices slots={context.slots} pick={pick} object={object} mesh={selectedInfo} onChange={changeObject} />
        )}
        {/* A shown result says the same in its notes. */}
        {!result && context.slots.length === 0 && project.meshes.some((item) => item.paintColors.length > 0) && (
          <StatusAlert status="warning" title={t('slicer.colors.oneMaterial')} />
        )}
        {!result && project.meshes.some((item) => item.colorsDropped) && (
          <StatusAlert status="warning" title={t('slicer.colors.dropped')} />
        )}

        <SimpleChoices
          context={context}
          choices={choices}
          overhangs={overhangs}
          onChange={(next) => edit(() => ({ choices: next }))}
        />
        {context.advanced && (
          <MoreOptions
            context={context}
            objects={objects}
            meshes={project.meshes}
            choices={choices}
            onChange={(next) => edit(() => ({ choices: next }))}
          />
        )}

        {/* Always in reach: stays at the bottom of the screen while scrolling through the choices. */}
        {/* Below the page's own padding, or the choices show through beneath the button. */}
        <div className="pr:sticky pr:-bottom-4 pr:z-10 pr:flex pr:flex-col pr:gap-2 pr:bg-background pr:py-3 pr:md:-bottom-6 pr:lg:-bottom-8">
          {job?.state === 'failed' && current && !job.outdated && (
            <StatusAlert status="danger" title={localized(job.error ?? undefined, language)} />
          )}
          {problem && <StatusAlert status="danger" title={problem} />}
          {error && <StatusAlert status="danger" title={error} />}
          {saveError && (
            <StatusAlert status="danger" title={t('slicer.prepare.notSaved')}>
              <span className="pr:flex pr:flex-col pr:items-start pr:gap-2">
                {saveError}
                <Button size="sm" variant="secondary" onPress={() => void flush().catch(() => undefined)}>
                  {t('slicer.prepare.saveAgain')}
                </Button>
              </span>
            </StatusAlert>
          )}
          {queued ? (
            <div className="pr:flex pr:items-center pr:gap-3" role="status">
              <Spinner size="sm" />
              <span className="pr:flex-1">{t(`slicer.job.${job?.state}`)}</span>
              <Button variant="secondary" onPress={() => void cancel()}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : (
            <Button
              fullWidth
              variant={result ? 'secondary' : 'primary'}
              onPress={() => void slice()}
              isPending={busy}
              isDisabled={!!problem || objects.length === 0 || !context.available || meshes.size === 0}
              data-cy="printers-slice"
            >
              <ScissorsIcon className="pr:size-4" /> {t(result ? 'slicer.sliceAgain' : 'slicer.slice')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
