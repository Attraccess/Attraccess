// Which resource's thumbnail and name currently carry a view-transition-name. A name may be held by one element only
// (a duplicate aborts the transition), yet one resource can be listed several times (once per group card on
// /resources). So list rows register as instances, and only one of them is named: the one that was pressed if it is
// still rendered, else the first one registered (on back, the list mounts afresh). The detail page header is the only
// copy on its page and asks without an instance.
const listeners = new Set<() => void>();
let morph: { resourceId: number; preferred: string | null } | null = null;
let pressed: { resourceId: number; instance: string } | null = null;
const instances = new Map<number, string[]>();

const notify = () => listeners.forEach((listener) => listener());

export const subscribeMorph = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getMorphId = () => morph?.resourceId ?? null;

export function setMorphId(id: number | null) {
  if (getMorphId() === id) return;
  morph = id === null ? null : { resourceId: id, preferred: pressed?.resourceId === id ? pressed.instance : null };
  notify();
}

/** A list row was pressed: if its press opens the resource, this row is the one that morphs. */
export function markMorphSource(resourceId: number, instance: string) {
  pressed = { resourceId, instance };
}

/** Adds a list row showing this resource; returns its removal. */
export function registerMorphInstance(resourceId: number, instance: string): () => void {
  instances.set(resourceId, [...(instances.get(resourceId) ?? []), instance]);
  if (morph?.resourceId === resourceId) notify();
  return () => {
    const rest = (instances.get(resourceId) ?? []).filter((other) => other !== instance);
    if (rest.length > 0) instances.set(resourceId, rest);
    else instances.delete(resourceId);
    if (morph?.resourceId === resourceId) notify();
  };
}

/** Whether this element of the resource carries the morph names now. Without an instance: the only copy on its page. */
export function isMorphNamed(resourceId: number, instance?: string): boolean {
  if (morph?.resourceId !== resourceId) return false;
  if (instance === undefined) return true;
  const rows = instances.get(resourceId) ?? [];
  const named = morph.preferred !== null && rows.includes(morph.preferred) ? morph.preferred : rows[0];
  return named === instance;
}
