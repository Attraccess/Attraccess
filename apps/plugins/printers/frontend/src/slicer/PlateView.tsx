// The 3D plate. three.js is loaded with the scene, only when this is shown.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { BuildVolume } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import type { PlateEvents, PlateState } from './scene/plateScene';
import { hasWebGl } from './scene/webgl';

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
  const { t } = usePrinterTranslations();
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<{ update(state: PlateState): void } | null>(null);
  const [supported] = useState(hasWebGl);
  const handlers = useRef(events);
  handlers.current = events;

  useEffect(() => {
    if (!supported || !host.current) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void import('./scene/plateScene').then(({ createPlateScene }) => {
      if (disposed || !host.current) return;
      const created = createPlateScene(host.current, volume, {
        onSelect: (id) => handlers.current.onSelect(id),
        onChange: (object) => handlers.current.onChange(object),
      });
      dispose = created.dispose;
      picture.current = created.picture;
      setScene(created);
    });
    return () => {
      disposed = true;
      picture.current = null;
      setScene(null);
      dispose?.();
    };
  }, [supported, volume, picture]);

  useEffect(() => scene?.update(state), [scene, state]);

  if (!supported) return <StatusAlert status="warning" title={t('slicer.noWebGl')} />;
  return <div ref={host} className="pr:h-full pr:w-full" aria-hidden data-cy="printers-slicer-plate" />;
}
