// One project: the plate on the left (on phones on top), the choices beside it, and after slicing the check and print.
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { applicableOptions } from '../../../shared/slicer/options';
import type { PlateObject, ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { localized } from '../shared/format';
import { slotName } from '../shared/slotName';
import { MoreOptions } from './MoreOptions';
import { checkPlate, plateColors } from './plateCheck';
import { PlateObjects } from './PlateObjects';
import { PrinterChooser } from './PrinterChooser';
import { libraryKey, standingsKey } from './projectCache';
import { PlatePane, type PlateSide } from './PlatePane';
import type { TakePicture } from './PlateView';
import { ResultPanel } from './ResultPanel';
import { SaveGuard } from './SaveGuard';
import { SimpleChoices } from './SimpleChoices';
import { SliceBar } from './SliceBar';
import { addModel, fetchFileOn } from './slicerApi';
import { useDraft } from './useDraft';
import { useMeshes } from './useMeshes';
import { useSliceOutcome } from './useSliceOutcome';
import { useSlicing } from './useSlicing';

export function ProjectEditor({
  project,
  context,
  isNewHere,
  onPrinter,
}: {
  project: ProjectView;
  context: SlicerContext;
  /** The file was used with another printer and never stood on this one. */
  isNewHere: boolean;
  /** Shows the file as it stands on another printer. */
  onPrinter: (printerId: number) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const [choosing, setChoosing] = useState(false);
  const picture = useRef<TakePicture>(null);
  const { draft, change, saved, take, flush, error: saveError, isUnsavable } = useDraft(project);
  const { objects, choices } = draft;
  const [meshInfos, setMeshInfos] = useState(project.meshes);
  const { meshes, isLoading, error: meshError } = useMeshes(project, objects);
  const [selected, setSelected] = useState<string | null>(objects[0]?.id ?? null);
  const [layFlat, setLayFlat] = useState(false);
  const [side, setSide] = useState<PlateSide>('model');
  const slicing = useSlicing(project, draft, {
    saved,
    flush,
    takePicture: async () => picture.current?.() ?? null,
    onQueued: (queued) => {
      void client.invalidateQueries({ queryKey: libraryKey });
      outcome.expect(queued.id);
      setSide('layers');
    },
  });
  const { job, current, setError } = slicing;
  const outcome = useSliceOutcome(job, current !== null);

  // Settings this printer cannot use stay with the file; they are named and not applied here.
  const { ignored } = applicableOptions(choices.advanced, context.limits, context.advanced);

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

  /** Saves first: the other printer shows the file as the server has it. */
  const changePrinter = async (printerId: number) => {
    setChoosing(false);
    if (printerId === project.printerId) return;
    await flush();
    await client.invalidateQueries({ queryKey: standingsKey(project.id) });
    onPrinter(printerId);
  };

  const loadAgain = async () => {
    const view = await fetchFileOn(project.id, project.printerId);
    if (!take(view, draft)) return;
    setMeshInfos(view.meshes);
    slicing.clear();
    select(view.objects[0]?.id ?? null);
    await slicing.reload();
  };

  const result = current?.state === 'done' && current.stats ? { job: current, stats: current.stats } : null;
  /** What keeps the plate from being sliced. */
  const obstacles = [
    check.misplaced && t(`slicer.problem.${check.misplaced.issue}`, { name: check.misplaced.name }),
    refused && t('slicer.problem.not_offered', { slot: slotName(refused.name, t), type: refused.type ?? '' }),
  ].filter((text) => text !== null);
  const failed = current?.state === 'failed' ? localized(current.error ?? undefined, language) : null;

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
              printerName={context.printerName}
              resourceId={context.resourceId}
              job={result.job}
              stats={result.stats}
              slots={context.slots}
              onOutdated={(reason) => {
                setError(reason);
                void slicing.reload();
              }}
            />
          )}
        </div>
        <Card>
          <Card.Content className="pr:flex pr:flex-row pr:flex-wrap pr:items-center pr:justify-between pr:gap-2">
            <span className="pr:flex pr:min-w-0 pr:flex-col">
              <span className="pr:text-xs pr:text-muted">{t('slicer.printer.label')}</span>
              <span className="pr:font-medium pr:wrap-anywhere">{context.printerName}</span>
            </span>
            <Button size="sm" variant="secondary" onPress={() => setChoosing(true)} data-cy="printers-slicer-change">
              {t('slicer.printer.change')}
            </Button>
          </Card.Content>
        </Card>
        {choosing && (
          <PrinterChooser
            fileId={project.id}
            objects={objects}
            selected={project.printerId}
            onSelect={(printerId) => void changePrinter(printerId).catch(() => undefined)}
            onClose={() => setChoosing(false)}
          />
        )}
        {isNewHere && <StatusAlert status="accent" title={t('slicer.printer.newHere')} />}
        {job?.state === 'done' && !current && !slicing.isChanged && (
          <StatusAlert status="warning" title={t('slicer.printer.sliceAgain', { name: context.printerName })} />
        )}
        {ignored.length > 0 && (
          <StatusAlert
            status="warning"
            title={t('slicer.printer.ignored', {
              names: ignored.map((key) => t(`slicer.option.${key}`)).join(', '),
            })}
          />
        )}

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
          isChanged={slicing.isChanged}
          isUnsavable={isUnsavable}
          onReload={loadAgain}
          problems={[...new Set([failed, ...obstacles, slicing.error].filter((text) => !!text))] as string[]}
          saveError={saveError}
          onSaveAgain={() => void flush().catch(() => undefined)}
          isAgain={job?.state === 'done'}
          hasResult={!!result}
          printerName={context.printerName}
          isPending={slicing.busy}
          isDisabled={obstacles.length > 0 || objects.length === 0 || !context.available || meshes.size === 0}
          onSlice={() => void slicing.slice()}
          onCancel={() => void slicing.cancel()}
        />
      </div>
    </div>
  );
}
