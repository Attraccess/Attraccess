import { SetStateAction, useCallback, useEffect, useState } from 'react';
import { mergeServerValues } from './mergeServerValues';

interface Options<T> {
  /** The stored values in the shape of the form, or undefined until they are loaded. Memoize it. */
  serverValues: T | undefined;
  /** What the form shows until the stored values are loaded. A constant from outside the component. */
  emptyValues: T;
  /** Names the edited record (and the opening of its editor): when it changes, the form starts from stored values. */
  recordKey: string | number | undefined;
}

/**
 * The values of a form that edits a stored record. When the record is loaded again while the form is open, fields the
 * user changed keep their value and the others follow the server.
 */
export function useServerFormValues<T extends object>({ serverValues, emptyValues, recordKey }: Options<T>) {
  const [form, setForm] = useState(() => {
    const values = serverValues ?? emptyValues;
    return { recordKey, values, lastServer: values };
  });

  useEffect(() => {
    setForm((current) => {
      if (current.recordKey !== recordKey) {
        const values = serverValues ?? emptyValues;
        return { recordKey, values, lastServer: values };
      }
      if (!serverValues) return current;
      return {
        recordKey,
        values: mergeServerValues(current.values, current.lastServer, serverValues),
        lastServer: serverValues,
      };
    });
  }, [serverValues, emptyValues, recordKey]);

  const setValues = useCallback((action: SetStateAction<T>) => {
    setForm((current) => ({
      ...current,
      values: typeof action === 'function' ? action(current.values) : action,
    }));
  }, []);

  /** After a save the form stays open for: shows what the server stored, except in fields changed since `submitted`. */
  const acceptSaved = useCallback((submitted: T, stored: T) => {
    setForm((current) => ({
      ...current,
      values: mergeServerValues(current.values, submitted, stored),
      lastServer: stored,
    }));
  }, []);

  return { values: form.values, setValues, acceptSaved };
}
