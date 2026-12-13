import { useLayoutEffect, useSyncExternalStore } from 'react';
import { isMorphNamed, registerMorphInstance, subscribeMorph } from './morphStore';

export const MORPH_THUMBNAIL = 'resource-thumb';
export const MORPH_TITLE = 'resource-title';

/**
 * The view-transition names for this resource's thumbnail and title, or none unless a transition is about to morph
 * this very element (see installViewTransitions). A list row passes its `instance` (the same resource can be listed
 * more than once, and only one copy may be named); the detail header, the only copy on its page, passes none.
 * Only the elements whose naming changes re-render.
 */
export function useMorphName(resourceId: number, instance?: string): { thumbnail?: string; title?: string } {
  // A layout effect, so a row of a list that mounts during a transition is named before the browser's snapshot.
  useLayoutEffect(
    () => (instance === undefined ? undefined : registerMorphInstance(resourceId, instance)),
    [resourceId, instance],
  );
  const isNamed = useSyncExternalStore(
    subscribeMorph,
    () => isMorphNamed(resourceId, instance),
    () => false,
  );
  return isNamed ? { thumbnail: MORPH_THUMBNAIL, title: MORPH_TITLE } : {};
}
