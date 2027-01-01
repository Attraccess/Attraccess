// What stands over the plate while it is worked on: the tools, the active one in numbers and the list of parts.
import { useEffect, useRef, useState, type Ref } from 'react';
import { MAX_OBJECTS } from '../../../shared/slicer/limits';
import type { BuildVolume, PlateObject } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import type { Room } from './EditorLayout';
import { arranged, copied } from './objectEdits';
import { ObjectsCard } from './ObjectsCard';
import type { PlateCheck } from './plateCheck';
import { placedSize, type DisplayMesh } from './scene/meshData';
import type { PlateTool } from './scene/plateScene';
import { ToolCard, type PlateActions } from './ToolCard';
import { ToolPanel } from './ToolPanel';

export type PlateHistory = Pick<PlateActions, 'undo' | 'redo' | 'canUndo' | 'canRedo'>;

export function PlateTools({
  room,
  hasListRoom,
  toolsRef,
  numbersRef,
  objects,
  meshes,
  colors,
  volume,
  check,
  selected,
  onSelect,
  tool,
  onTool,
  refusedSize,
  history,
  onAdd,
  onObjects,
  onRefused,
}: {
  room: Room;
  /** The list of objects stays while a tool shows its numbers. */
  hasListRoom: boolean;
  /** Get the tools and the numbers of the active one, to be measured. */
  toolsRef: Ref<HTMLDivElement>;
  numbersRef: Ref<HTMLDivElement>;
  objects: PlateObject[];
  /** The models that are loaded, by id. */
  meshes: ReadonlyMap<string, DisplayMesh>;
  colors: ReadonlyMap<string, string[]>;
  volume: BuildVolume;
  check: PlateCheck;
  selected: string | null;
  onSelect: (id: string | null) => void;
  tool: PlateTool | null;
  onTool: (tool: PlateTool | null) => void;
  /** The object as it was when the handles asked for a size it cannot have. */
  refusedSize: PlateObject | null;
  history: PlateHistory;
  onAdd: (file: File) => Promise<unknown>;
  onObjects: (change: (current: PlateObject[]) => PlateObject[]) => void;
  /** Why something was not done. */
  onRefused: (reason: string) => void;
}) {
  const { t } = usePrinterTranslations();
  const box = useRef<HTMLDivElement>(null);
  const object = objects.find((item) => item.id === selected) ?? null;
  const mesh = object && meshes.get(object.meshId);

  // The button that deleted a part cannot be pressed again without another one.
  const [deleted, setDeleted] = useState(0);
  useEffect(() => {
    if (!deleted) return undefined;
    const focus = () =>
      ['[role=listbox]', 'button:not(:disabled)']
        .map((target) => box.current?.querySelector<HTMLElement>(target))
        .find((element) => element)
        ?.focus();
    focus();
    // The dialog that asked may still let go of the focus while it closes. Then nothing has it.
    let left = 10;
    const timer = setInterval(() => {
      if (document.activeElement === document.body) focus();
      if (--left === 0) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [deleted]);

  const arrange = () => {
    const places = arranged(objects, meshes, volume);
    if (!places) return onRefused(t('slicer.prepare.noRoom'));
    onObjects((current) => current.map((item) => ({ ...item, ...places.get(item.id) })));
  };

  const copy = () => {
    if (!object || !mesh) return;
    if (objects.length >= MAX_OBJECTS) return onRefused(t('slicer.object.copyLimit', { max: MAX_OBJECTS }));
    const next = copied(object, mesh, volume, check.taken);
    if (!next) return onRefused(t('slicer.prepare.noCopyRoom'));
    onObjects((current) => [...current, next]);
    onSelect(next.id);
  };

  const remove = () => {
    if (!object) return;
    onObjects((current) => current.filter((item) => item.id !== object.id));
    onSelect(null);
    setDeleted((count) => count + 1);
  };

  const close = () => {
    const button = box.current?.querySelector<HTMLElement>(`[data-cy=printers-slicer-tool-${tool}]`);
    onTool(null);
    // It would be on nothing: what had the focus goes away.
    button?.focus({ preventScroll: true });
  };

  const { top, right, bottom } = room.insets;
  const isPanelShown = !!(tool && object && mesh);
  return (
    <div
      ref={box}
      // On the way down: a text field keeps its keys to itself. Not for a dialog a tool opened, which is elsewhere.
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape' && tool && box.current?.contains(event.target as Node)) close();
      }}
      className="pr:pointer-events-none pr:absolute pr:left-3 pr:flex pr:flex-col pr:justify-between pr:gap-2"
      style={{ top: top + 12, right: right + 12, bottom: bottom + 12 }}
    >
      <div className="pr:flex pr:min-h-0 pr:flex-1 pr:items-start pr:gap-2">
        <div ref={toolsRef} className="pr:flex pr:max-h-full pr:shrink-0">
          <ToolCard
            tool={tool}
            onTool={onTool}
            object={object}
            mayCopy={!!mesh}
            mayArrange={objects.length > 1}
            actions={{ ...history, add: onAdd, arrange, copy, remove }}
            columns={room.toolColumns}
          />
        </div>
        {tool && object && mesh && (
          <div className={`pr:flex pr:max-h-full pr:min-w-0 pr:flex-1 ${room.isSheet ? 'pr:self-end' : ''}`}>
            <ToolPanel
              ref={numbersRef}
              tool={tool}
              object={object}
              size={placedSize(mesh, object)}
              refusedSize={refusedSize === object}
              isCompact={room.isSheet || room.toolColumns > 1}
              onTool={onTool}
              onClose={close}
              onChange={(patch) =>
                onObjects((current) =>
                  current.map((item) => (item.id === object.id ? { ...item, ...patch(item) } : item)),
                )
              }
            />
          </div>
        )}
      </div>
      {/* Without room for both they would cover the plate together. */}
      {!(isPanelShown && !hasListRoom) && (
        <ObjectsCard
          objects={objects}
          colors={colors}
          marked={check.marked}
          selected={selected}
          onSelect={onSelect}
          isInitiallyOpen={!room.isSheet && room.toolColumns === 1}
        />
      )}
    </div>
  );
}
