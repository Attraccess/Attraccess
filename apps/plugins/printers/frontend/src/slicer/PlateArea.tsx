// The plate with the tools on top of it, and what a drag, a turn or a new size does to the objects.
import { useState, type RefObject } from 'react';
import { Spinner } from '@heroui/react';
import type { BuildVolume, PlateObject } from '../../../shared/slicer/types';
import type { Room } from './EditorLayout';
import { scaledBy, turnedBy } from './objectEdits';
import type { PlateCheck } from './plateCheck';
import { PlateTools, type PlateHistory } from './PlateTools';
import { PlateView, type TakePicture } from './PlateView';
import { useSize } from './useSize';
import type { PlateState, PlateTool } from './scene/plateScene';

/** The distance of what floats over the plate to the edge and to each other. */
const GAP = 12;
/** So much of the width is kept for the plate before it moves aside for the numbers of a tool. */
const LEAST_WIDTH = 420;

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
  const { insets } = room;
  const left = toolsWidth + GAP;
  // Only what is on the page: the numbers go away with the tool. In a low window they lie above the plate, on a phone
  // below it, else at its side where there is room for both.
  const isBeside = !room.isSheet && room.toolColumns === 1;
  const isRoomBeside = width - insets.right - left - numbersWidth >= LEAST_WIDTH;
  const covered = numbersHeight ? numbersHeight + GAP : 0;
  const change = (id: string, to: (object: PlateObject) => PlateObject, step?: string) =>
    onObjects((list) => list.map((item) => (item.id === id ? to(item) : item)), step);
  return (
    <div ref={area} className="pr:absolute pr:inset-0" hidden={isHidden}>
      <PlateView
        volume={volume}
        insets={{
          right: insets.right,
          left: left + (isBeside && numbersWidth && isRoomBeside ? numbersWidth + GAP : 0),
          top: insets.top + (isBeside || room.isSheet ? 0 : covered),
          bottom: insets.bottom + (room.isSheet ? covered : 0),
        }}
        picture={picture}
        state={{ ...state, marked: check.marked }}
        events={{
          onSelect,
          onChange: (next, gesture) => {
            // Laying flat is meant once; a later tap selects again.
            if (tool === 'flat') onTool(null);
            change(next.id, () => next, `drag:${gesture}`);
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
