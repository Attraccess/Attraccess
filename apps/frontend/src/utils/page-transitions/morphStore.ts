// Which resource's row thumbnail and name currently carry a view-transition-name. Only one element may hold a name
// during a transition (duplicates abort it), so only the clicked row and the page it opens are ever named.
const listeners = new Set<() => void>();
let morphId: number | null = null;

export const subscribeMorph = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getMorphId = () => morphId;

export function setMorphId(id: number | null) {
  if (morphId === id) return;
  morphId = id;
  listeners.forEach((listener) => listener());
}
