// The objects of the plate as a list, and what can be done with the selected one.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Button, SelectableCardList, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { LayoutGridIcon } from 'lucide-react';
import { arrangeOnBed, freeSpots, onBed } from '../../../shared/slicer/geometry';
import { MAX_OBJECTS } from '../../../shared/slicer/limits';
import type { MeshInfo, PlateObject, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ColorChoices } from './ColorChoices';
import { ModelButton } from './ModelButton';
import { ObjectControls } from './ObjectControls';
import type { PickSlot, PlateCheck } from './plateCheck';
import { placedSize, type DisplayMesh } from './scene/meshData';
import { randomId } from '../shared/randomId';

const focusIn = (box: RefObject<HTMLElement | null>, selector: string) =>
  box.current?.querySelector<HTMLElement>(selector)?.focus();

export function PlateObjects({
  context,
  objects,
  meshInfos,
  meshes,
  check,
  pick,
  selected,
  onSelect,
  layFlat,
  onLayFlat,
  onAdd,
  onObjects,
  onRefused,
  hasResult,
}: {
  context: SlicerContext;
  objects: PlateObject[];
  meshInfos: MeshInfo[];
  /** The models that are loaded, by id. */
  meshes: ReadonlyMap<string, DisplayMesh>;
  check: PlateCheck;
  pick: PickSlot;
  selected: string | null;
  onSelect: (id: string | null) => void;
  layFlat: boolean;
  onLayFlat: (active: boolean) => void;
  onAdd: (file: File) => Promise<unknown>;
  onObjects: (change: (current: PlateObject[]) => PlateObject[]) => void;
  /** Why something was not done. */
  onRefused: (reason: string) => void;
  /** A result is shown, which says in its notes what happened to the colours. */
  hasResult: boolean;
}) {
  const { t } = usePrinterTranslations();
  const box = useRef<HTMLDivElement>(null);
  const object = objects.find((item) => item.id === selected);
  const mesh = object && meshes.get(object.meshId);
  const info = object && meshInfos.find((item) => item.id === object.meshId);
  const inUse = meshInfos.filter((item) => objects.some(({ meshId }) => meshId === item.id));

  // The button that deleted an object went away with it.
  const [deleted, setDeleted] = useState(0);
  useEffect(() => {
    if (deleted) focusIn(box, box.current?.querySelector('[role=listbox]') ? '[role=listbox]' : 'button');
  }, [deleted]);

  // A copy or a tap on the plate selects an object whose card may be out of sight in the list. Only the list is
  // scrolled: the page must not move away from the plate.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const list = box.current?.querySelector<HTMLElement>('[role=listbox]');
      const card = list?.querySelector<HTMLElement>('[role=option][aria-selected=true]');
      if (!list || !card) return;
      const [shown, wanted] = [list.getBoundingClientRect(), card.getBoundingClientRect()];
      if (wanted.top < shown.top) list.scrollTop -= shown.top - wanted.top;
      else if (wanted.bottom > shown.bottom) list.scrollTop += wanted.bottom - shown.bottom;
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, objects.length]);

  const change = (patch: (current: PlateObject) => Partial<PlateObject>, id = object?.id) =>
    onObjects((current) => current.map((item) => (item.id === id ? { ...item, ...patch(item) } : item)));

  const arrange = () => {
    const sizes = objects.map((item): [number, number] => {
      const source = meshes.get(item.meshId);
      const size = source ? placedSize(source, item) : [0, 0];
      return [size[0], size[1]];
    });
    const places = arrangeOnBed(sizes, context.volume);
    if (!places) return onRefused(t('slicer.prepare.noRoom'));
    onObjects((current) => current.map((item, index) => ({ ...item, x: places[index][0], y: places[index][1] })));
  };

  const copy = () => {
    if (!object || !mesh) return;
    const [width, depth] = placedSize(mesh, object);
    const [[x, y]] = freeSpots([[width, depth]], context.volume, check.taken);
    // Without a free spot it names one off the plate.
    const spot = { minX: x - width / 2, minY: y - depth / 2, maxX: x + width / 2, maxY: y + depth / 2 };
    if (!onBed(spot, context.volume)) return onRefused(t('slicer.prepare.noCopyRoom'));
    const next = { ...object, id: randomId(), x, y };
    onObjects((current) => [...current, next]);
    onSelect(next.id);
  };

  return (
    <div ref={box} className="pr:flex pr:flex-col pr:gap-4">
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        <ModelButton label={t('slicer.prepare.add')} onFile={onAdd} />
        <Button variant="secondary" onPress={arrange} isDisabled={objects.length < 2}>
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
              <span className="pr:wrap-anywhere pr:font-medium">{item.name}</span>
              {check.marked.has(item.id) && (
                <span className="pr:text-xs pr:text-danger">{t('slicer.prepare.outside')}</span>
              )}
            </>
          )}
          onSelectionChange={(next) => onSelect(next === null ? null : String(next))}
        />
      )}
      {object && mesh && (
        <ObjectControls
          object={object}
          size={placedSize(mesh, object)}
          mayCopy={objects.length < MAX_OBJECTS}
          layFlat={layFlat}
          onLayFlat={onLayFlat}
          onChange={change}
          onCopy={copy}
          onDelete={() => {
            onObjects((list) => list.filter((item) => item.id !== object.id));
            onSelect(null);
            setDeleted((count) => count + 1);
          }}
        />
      )}
      {object && info && context.slots.length > 0 && (
        <ColorChoices
          slots={context.slots}
          materials={context.materials}
          pick={pick}
          object={object}
          mesh={info}
          onChange={change}
        />
      )}
      {!hasResult && <ColorNotices context={context} meshes={inUse} />}
    </div>
  );
}

/** What happens to the colours of the models on the plate. */
function ColorNotices({ context, meshes }: { context: SlicerContext; meshes: MeshInfo[] }) {
  const { t } = usePrinterTranslations();
  const oneColor = context.slots.length === 0 && meshes.some((mesh) => mesh.paintColors.length > 0);
  return (
    <>
      {oneColor && (
        <StatusAlert
          status="warning"
          title={t(context.noMaterials ? 'slicer.colors.noMaterials' : 'slicer.colors.oneMaterial')}
        />
      )}
      {meshes.some((mesh) => mesh.colorsDropped) && <StatusAlert status="warning" title={t('slicer.colors.dropped')} />}
    </>
  );
}
