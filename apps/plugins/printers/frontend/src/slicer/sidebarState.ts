// Whether the sidebar shows the slicer's entry: one cheap answer of the backend, asked on sign-in and after the slicer
// settings were saved. Used by the plugin class and the settings forms.
import { mayPass } from './ownChanges';
import { fetchOverview } from './slicerApi';

/** Without an answer it is asked again after these. */
const RETRY_AFTER_MS = [2_000, 10_000, 30_000];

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

async function ask(question: number, tries: number): Promise<void> {
  const answer = await fetchOverview().then(
    (overview) => overview.offered,
    // A refusal says no; without an answer the entry stays as it is.
    (failure) => (mayPass(failure) ? null : false),
  );
  if (question !== asked) return;
  if (answer !== null) return set(answer);
  if (tries < RETRY_AFTER_MS.length)
    setTimeout(() => void (question === asked && ask(question, tries + 1)), RETRY_AFTER_MS[tries]);
}

export async function refreshSlicerOffered(signedIn = true): Promise<void> {
  const question = ++asked;
  if (!signedIn) return set(false);
  await ask(question, 0);
}
