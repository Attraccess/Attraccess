// The plate with the tools on top of it, and what a drag, a turn or a new size does to the objects.
import { useState, type RefObject } from 'react';
import { Spinner } from '@heroui/react';
import type { BuildVolume, PlateObject } from '../../../shared/slicer/types';
import type { Room } from './EditorLayout';
import { onPlateRange, scaledBy, turnedBy } from './objectEdits';
import type { PlateCheck } from './plateCheck';
import { plateRoom } from './plateRoom';
import { PlateTools, type PlateHistory } from './PlateTools';
import { PlateView, type TakePicture } from './PlateView';
import { useSize } from './useSize';
import type { PlateState, PlateTool } from './scene/plateScene';

export function PlateArea({
  room,
  volume,
  state,
  check,
  picture,
  history,
  isHidden,
  isLoading,
  onSelect,
  onTool,
  onAdd,
  onObjects,
  onRefused,
}: {
  room: Room;
  volume: BuildVolume;
  state: Omit<PlateState, 'marked'>;
  check: PlateCheck;
  picture: RefObject<TakePicture>;
  history: PlateHistory;
  /** Behind the layers; it stays, as slicing takes the picture for the file list from it. */
  isHidden: boolean;
  isLoading: boolean;
  onSelect: (id: string | null) => void;
  onTool: (tool: PlateTool | null) => void;
  onAdd: (file: File) => Promise<unknown>;
  /** Changes with the same `step` are taken back together. */
  onObjects: (change: (current: PlateObject[]) => PlateObject[], step?: string) => void;
  onRefused: (reason: string) => void;
}) {
  const [refusedSize, setRefusedSize] = useState<PlateObject | null>(null);
  const { objects, selected, tool } = state;
  const [area, { width }] = useSize();
  const [tools, { width: toolsWidth }] = useSize();
  const [numbers, { width: numbersWidth, height: numbersHeight }] = useSize();
  const { hasListRoom, insets } = plateRoom(room, width, toolsWidth, { width: numbersWidth, height: numbersHeight });
  const change = (id: string, to: (object: PlateObject) => PlateObject, step?: string) =>
    onObjects((list) => list.map((item) => (item.id === id ? to(item) : item)), step);
  return (
    <div ref={area} className="pr:absolute pr:inset-0" hidden={isHidden}>
      <PlateView
        volume={volume}
        insets={insets}
        picture={picture}
        state={{ ...state, marked: check.marked }}
        events={{
          onSelect,
          onChange: (next, gesture) => {
            // Laying flat is meant once; a later tap selects again.
            if (tool === 'flat') onTool(null);
            // Seen from low down, a small drag reaches far beyond what can be saved.
            const [x, y] = [onPlateRange(next.x), onPlateRange(next.y)];
            change(next.id, () => ({ ...next, x, y }), `drag:${gesture}`);
          },
          onTurn: (id, by) => change(id, (item) => turnedBy(item, by)),
          onSize: (id, factor) => {
            const object = objects.find((item) => item.id === id);
            const scale = object && scaledBy(object, factor);
            setRefusedSize(object && !scale ? object : null);
            if (scale) change(id, () => ({ ...object, scale }));
          },
        }}
      />
      {isLoading && <Spinner className="pr:absolute pr:inset-0 pr:m-auto" />}
      <PlateTools
        room={room}
        hasListRoom={hasListRoom}
        toolsRef={tools}
        numbersRef={numbers}
        objects={objects}
        meshes={state.meshes}
        colors={state.colors}
        volume={volume}
        check={check}
        selected={selected}
        onSelect={onSelect}
        tool={tool}
        onTool={onTool}
        refusedSize={refusedSize}
        history={history}
        onAdd={onAdd}
        onObjects={onObjects}
        onRefused={onRefused}
      />
    </div>
  );
}
