// Requests without an answer: the server may have done them all the same. The editor gives each an id and finds it
// again in what the server has. Used by useDraft and useSlicing.
import { MAX_UNANSWERED_WRITES } from '../../../shared/slicer/limits';
import { isOwnWrite } from '../../../shared/slicer/revision';
import type { ProjectView } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';

/** A refusal stays one however often it is asked; no answer or a fault of the server may pass. */
export const mayPass = (failure: unknown) => !(failure instanceof PrintersApiError) || failure.status >= 500;

/** Not `randomUUID`, which browsers offer only over HTTPS. */
export const newWriteId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** The first request without an answer is the likeliest to have arrived, then the newest ones. */
export const named = (ids: readonly string[]): string[] =>
  ids.length > MAX_UNANSWERED_WRITES ? [ids[0], ...ids.slice(1 - MAX_UNANSWERED_WRITES)] : [...ids];

/**
 * Whether the server has nothing but what the editor saw (`seen`) and what it sent itself. Else somebody else changed
 * the file.
 */
export function isOwnState(
  view: Pick<ProjectView, 'writes' | 'isNew'>,
  seen: Pick<ProjectView, 'writes'>,
  saves: readonly string[],
  uploads: readonly string[],
): boolean {
  const isOwn = (part: keyof ProjectView['writes']) => isOwnWrite(view.writes[part], seen.writes[part], saves, uploads);
  return isOwn('common') && (view.isNew || isOwn('printer'));
}
