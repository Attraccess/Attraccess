// One project: the plate on the left (on phones on top), the choices beside it, and after slicing the check and print.
import { useMemo, useRef, useState } from 'react';
import { Card, Spinner, Tabs } from '@heroui/react';
import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { LayoutGridIcon, ScissorsIcon } from 'lucide-react';
import { autoSlot } from '../../../shared/slicer/colors';
import { arrange, boundsOf, placedPositions, placementIssue, rectOf } from '../../../shared/slicer/geometry';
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
  const { objects, choices } = draft;

  const meshInfo = (object: PlateObject) => project.meshes.find((mesh) => mesh.id === object.meshId);
  const object = objects.find((item) => item.id === selected) ?? null;
  const mesh = object ? meshes.get(object.meshId) : undefined;
  const selectedInfo = object ? meshInfo(object) : undefined;

  const loaded = objects.filter((item) => meshes.has(item.meshId));
  const marked = new Set<string>();
  let problem: string | null = null;
  for (const item of loaded) {
    const source = meshes.get(item.meshId);
    if (!source) continue;
    const issue = placementIssue(boundsOf(placedPositions(source.positions, item)), context.volume);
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

  const colorsOf = (item: PlateObject): string[] => {
    const info = meshInfo(item);
    const slotColor = (slot: number | null, color: string | null) => {
      if (context.slots.length === 0) return context.spool?.color ?? color ?? PLAIN;
      const number =
        slot !== null && context.slots.some((entry) => entry.slot === slot) ? slot : autoSlot(color, context.slots);
      return context.slots.find((entry) => entry.slot === number)?.color ?? color ?? PLAIN;
    };
    const base = slotColor(item.slot, info?.color ?? null);
    const painted = (info?.paintColors ?? []).map((color, index) =>
      // Without a changer everything prints in one material.
      context.slots.length === 0 ? base : slotColor(item.paintSlots[index] ?? null, color),
    );
    return [base, ...painted];
  };

  const setObjects = (next: (current: PlateObject[]) => PlateObject[]) =>
    change((current) => ({ objects: next(current.objects) }));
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
    setError(null);
    return list.map((item, index) => ({ ...item, x: places[index][0], y: places[index][1] }));
  };

  const copy = () => {
    if (!object) return;
    const bed = rectOf(context.volume.bed);
    const next = { ...object, id: crypto.randomUUID(), x: (bed.minX + bed.maxX) / 2, y: (bed.minY + bed.maxY) / 2 };
    setObjects((current) => arrangeAll([...current, next]));
    setSelected(next.id);
  };

  const add = async (file: File) => {
    await flush();
    const next = await addModel(project.printerId, project.id, file);
    setProject(next);
    replace(next);
    setSelected(next.objects[next.objects.length - 1]?.id ?? null);
  };

  const slice = async () => {
    setBusy(true);
    setError(null);
    try {
      await flush();
      const queued = await sliceProject(project.printerId, project.id);
      setSlicedDraft(JSON.stringify(draft));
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

  return (
    <div className="pr:flex pr:flex-col pr:gap-4 pr:lg:flex-row pr:lg:items-start" data-cy="printers-slicer-editor">
      <div className="pr:flex pr:min-w-0 pr:flex-col pr:gap-2 pr:lg:sticky pr:lg:top-4 pr:lg:flex-1">
        {result && (
          <Tabs selectedKey={view} onSelectionChange={(key) => setView(key as 'model' | 'layers')}>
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
              {showLayers ? (
                <LayerView
                  printerId={project.printerId}
                  projectId={project.id}
                  jobId={result.job.id}
                  volume={context.volume}
                  filaments={result.stats.filaments}
                />
              ) : (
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
                  events={{ onSelect: setSelected, onChange: changeObject }}
                />
              )}
            </div>
          </Card.Content>
        </Card>
        {!showLayers && <p className="pr:text-xs pr:text-muted">{t('slicer.prepare.gestures')}</p>}
        {meshes.size < project.meshes.length && !meshError && <Spinner />}
        {meshError && <StatusAlert status="danger" title={errorText(meshError, language)} />}
      </div>

      <div className="pr:flex pr:min-w-0 pr:flex-col pr:gap-4 pr:lg:w-96">
        {!context.available && <StatusAlert status="warning" title={t('slicer.unavailable')} />}
        {result && (
          <ResultPanel
            printerId={project.printerId}
            resourceId={context.resourceId}
            projectId={project.id}
            job={result.job}
            stats={result.stats}
            picture={picture}
          />
        )}
        {job?.state === 'failed' && current && !job.outdated && (
          <StatusAlert status="danger" title={localized(job.error ?? undefined, language)} />
        )}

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
            onSelectionChange={(next) => setSelected(next === null ? null : String(next))}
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
              setSelected(null);
            }}
          />
        )}
        {object && selectedInfo && context.slots.length > 0 && (
          <ColorChoices slots={context.slots} object={object} mesh={selectedInfo} onChange={changeObject} />
        )}
        {context.slots.length === 0 && project.meshes.some((item) => item.paintColors.length > 0) && (
          <StatusAlert status="warning" title={t('slicer.colors.oneMaterial')} />
        )}
        {project.meshes.some((item) => item.colorsDropped) && (
          <StatusAlert status="warning" title={t('slicer.colors.dropped')} />
        )}

        <SimpleChoices
          context={context}
          choices={choices}
          overhangs={overhangs}
          onChange={(next) => change(() => ({ choices: next }))}
        />
        {context.advanced && (
          <MoreOptions context={context} choices={choices} onChange={(next) => change(() => ({ choices: next }))} />
        )}

        {/* Always in reach: stays at the bottom of the screen while scrolling through the choices. */}
        <div className="pr:sticky pr:bottom-0 pr:z-10 pr:flex pr:flex-col pr:gap-2 pr:bg-background pr:py-3">
          {problem && <StatusAlert status="danger" title={problem} />}
          {(error ?? saveError) && <StatusAlert status="danger" title={error ?? saveError ?? ''} />}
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
