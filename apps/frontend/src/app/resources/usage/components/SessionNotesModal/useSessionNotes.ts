import { useCallback, useState } from 'react';

/**
 * What was typed into a notes dialog, kept per session until the start or end happened (`clearNotes`). Used by the
 * start flow, the cards of one's own and another person's session, and the parallel list.
 */
export function useSessionNotes(sessionKey: string) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const setNotes = useCallback(
    (notes: string) => setDrafts((current) => ({ ...current, [sessionKey]: notes })),
    [sessionKey],
  );
  /** For the session that is over, by default the current one; what was typed for other sessions stays. */
  const clearNotes = useCallback(
    (key = sessionKey) => setDrafts((current) => ({ ...current, [key]: '' })),
    [sessionKey],
  );

  return { notes: drafts[sessionKey] ?? '', setNotes, clearNotes };
}
