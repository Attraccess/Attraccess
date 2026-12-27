// The 3D plate. three.js is loaded with the scene, only when this is shown.
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { BuildVolume } from '../../../shared/slicer/types';
import type { PlateEvents, PlateState } from './scene/plateScene';
import { SceneNotice } from './SceneNotice';
import { useScene } from './useScene';

export type TakePicture = (() => Promise<Blob | null>) | null;

export function PlateView({
  volume,
  state,
  events,
  picture,
}: {
  volume: BuildVolume;
  state: PlateState;
  events: PlateEvents;
  /** Set to a function that draws the plate as a PNG while the plate is mounted, also when it is hidden. */
  picture: RefObject<TakePicture>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handlers = useRef(events);
  handlers.current = events;

  const load = useCallback(async () => {
    const { createPlateScene } = await import('./scene/plateScene');
    return (element: HTMLElement) =>
      createPlateScene(element, volume, {
        onSelect: (id) => handlers.current.onSelect(id),
        onChange: (object) => handlers.current.onChange(object),
      });
  }, [volume]);
  const { scene, problem } = useScene(host, load);

  useEffect(() => {
    picture.current = scene?.picture ?? null;
    return () => {
      picture.current = null;
    };
  }, [scene, picture]);

  useEffect(() => scene?.update(state), [scene, state]);

  if (problem) return <SceneNotice problem={problem} />;
  return <div ref={host} className="pr:h-full pr:w-full" aria-hidden data-cy="printers-slicer-plate" />;
}
