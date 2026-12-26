// Whether the sidebar shows the slicer's entry: one cheap answer of the backend, asked on sign-in and after the slicer
// settings were saved. Used by the plugin class and the settings forms.
import { fetchOverview } from './slicerApi';

let offered = false;
/** Counts the questions, so a slow answer about an earlier sign-in is dropped. */
let asked = 0;
const listeners = new Set<() => void>();

export const isSlicerOffered = () => offered;

export function subscribeSlicerOffered(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(next: boolean): void {
  if (offered === next) return;
  offered = next;
  for (const listener of listeners) listener();
}

export async function refreshSlicerOffered(signedIn = true): Promise<void> {
  const question = ++asked;
  if (!signedIn) return set(false);
  const next = await fetchOverview().then(
    (overview) => overview.offered,
    () => false,
  );
  if (question === asked) set(next);
}
