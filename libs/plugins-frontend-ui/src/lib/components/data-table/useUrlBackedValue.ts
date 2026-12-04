// A URL param value mirrored in local state, so a controlled input shows every keystroke at once
// FEATURE: a table's search field keeps up with fast typing
import { useEffect, useRef, useState } from 'react';

/**
 * The data router commits a URL change in a transition, so a field bound to the URL param alone renders its old
 * value until then and the next keystroke appends to that, losing characters. This keeps the typed value locally
 * and writes it with `write`. A URL change that is not one of these writes (back/forward, a link) replaces it.
 */
export function useUrlBackedValue(urlValue: string, write: (value: string) => void): [string, (value: string) => void] {
  const [value, setValue] = useState(urlValue);
  // Values written but not yet seen in the URL, oldest first.
  const pending = useRef<string[]>([]);

  useEffect(() => {
    const index = pending.current.indexOf(urlValue);
    if (index >= 0) {
      pending.current.splice(0, index + 1);
      return;
    }
    pending.current = [];
    setValue(urlValue);
  }, [urlValue]);

  const update = (next: string) => {
    if (next === urlValue) pending.current = [];
    else pending.current.push(next);
    setValue(next);
    write(next);
  };
  return [value, update];
}
