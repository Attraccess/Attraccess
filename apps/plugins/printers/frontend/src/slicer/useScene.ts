// A 3D view in its box, made once three.js is loaded and taken down with the page. Used by PlateView and LayerView.
import { useEffect, useState, type RefObject } from 'react';
import { hasWebGl } from './scene/webgl';

/** Why there is no view: this browser cannot show 3D, or what draws it could not be loaded. */
export type SceneProblem = { kind: 'unsupported' } | { kind: 'load'; reason: unknown };

/**
 * `load` fetches what draws the view and tells how to make it; a new function makes a new view. Null: nothing to show
 * yet.
 */
export function useScene<Scene extends { dispose(): void }>(
  host: RefObject<HTMLElement | null>,
  load: (() => Promise<(host: HTMLElement) => Scene>) | null,
): { scene: Scene | null; problem: SceneProblem | null } {
  const [scene, setScene] = useState<Scene | null>(null);
  const [problem, setProblem] = useState<SceneProblem | null>(() => (hasWebGl() ? null : { kind: 'unsupported' }));
  const isUnsupported = problem?.kind === 'unsupported';

  useEffect(() => {
    if (isUnsupported || !load) return;
    let isGone = false;
    let made: Scene | undefined;
    const start = (make: (host: HTMLElement) => Scene) => {
      if (isGone || !host.current) return;
      try {
        made = make(host.current);
        setScene(made);
      } catch {
        // The browser promised 3D and gives none: its graphics are switched off or used up.
        setProblem({ kind: 'unsupported' });
      }
    };
    load().then(start, (reason: unknown) => !isGone && setProblem({ kind: 'load', reason }));
    return () => {
      isGone = true;
      setScene(null);
      made?.dispose();
    };
  }, [isUnsupported, load, host]);

  return { scene, problem };
}
