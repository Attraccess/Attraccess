// The plate with the tools on top of it, and what a drag, a turn or a new size does to the objects.
import { useState, type RefObject } from 'react';
import { Spinner } from '@heroui/react';
import type { BuildVolume, PlateObject } from '../../../shared/slicer/types';
import type { Room } from './EditorLayout';
import { scaledBy, turnedBy } from './objectEdits';
import type { PlateCheck } from './plateCheck';
import { PlateTools, type PlateHistory } from './PlateTools';
import { PlateView, type TakePicture } from './PlateView';
import type { PlateState, PlateTool } from './scene/plateScene';

/** What the tools cover at the left, for the plate to stand clear of them. */
const TOOLS_WIDTH = 64;
/** What the numbers of a tool cover at the bottom of a phone. */
const NUMBERS_HEIGHT = 210;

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
  const change = (id: string, to: (object: PlateObject) => PlateObject, step?: string) =>
    onObjects((list) => list.map((item) => (item.id === id ? to(item) : item)), step);
  return (
    <div className="pr:absolute pr:inset-0" hidden={isHidden}>
      <PlateView
        volume={volume}
        insets={{
          ...room.insets,
          left: TOOLS_WIDTH,
          bottom: room.insets.bottom + (room.isSheet && tool && selected ? NUMBERS_HEIGHT : 0),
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
