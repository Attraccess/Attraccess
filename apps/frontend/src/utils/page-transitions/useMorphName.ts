import { useSyncExternalStore } from 'react';
import { getMorphId, subscribeMorph } from './morphStore';

export const MORPH_THUMBNAIL = 'resource-thumb';
export const MORPH_TITLE = 'resource-title';

/**
 * The view-transition names for this resource's thumbnail and title, or none unless a transition is about to morph
 * this very resource (see installViewTransitions).
 */
export function useMorphName(resourceId: number): { thumbnail?: string; title?: string } {
  const morphId = useSyncExternalStore(subscribeMorph, getMorphId, () => null);
  return morphId === resourceId ? { thumbnail: MORPH_THUMBNAIL, title: MORPH_TITLE } : {};
}
