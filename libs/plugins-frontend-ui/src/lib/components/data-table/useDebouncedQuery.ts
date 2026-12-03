// The search text a server query uses: the typed text once typing paused, a cleared search at once
// FEATURE: server tables search without a request per keystroke
import { useDebounce } from '../../hooks/useDebounce';

export const SEARCH_DEBOUNCE_MS = 300;

export function useDebouncedQuery(query: string): string {
  const debounced = useDebounce(query, SEARCH_DEBOUNCE_MS);
  return query === '' ? '' : debounced;
}
