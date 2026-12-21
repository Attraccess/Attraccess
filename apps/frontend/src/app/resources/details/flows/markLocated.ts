/** How long a thing that a link led to keeps its ring (the animation in motion.css takes as long). */
export const LOCATED_MS = 3000;

/**
 * Puts the ring of `motion.css` on an element for a while. It is an attribute of the element, not of React state or of
 * the flow: nothing of the flow changes. Returns what takes the ring away early.
 */
export function markLocated(element: HTMLElement): () => void {
  element.dataset.located = 'true';
  const timer = setTimeout(() => delete element.dataset.located, LOCATED_MS);
  return () => {
    clearTimeout(timer);
    delete element.dataset.located;
  };
}
