// The plate and choices being edited, saved to the project a moment after the last change. Used by ProjectEditor.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlateObject, ProjectView, SliceChoices } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { saveProject } from './slicerApi';

export interface Draft {
  objects: PlateObject[];
  choices: SliceChoices;
}

const SAVE_AFTER_MS = 700;
/** A save that failed for want of an answer is tried again after these, the last one for good. */
const RETRY_AFTER_MS = [3_000, 10_000, 30_000];

/** A refusal stays one however often it is asked; no answer or a fault of the server may pass. */
const mayPass = (failure: unknown) => !(failure instanceof PrintersApiError) || failure.status >= 500;

export function useDraft(project: ProjectView) {
  const { language } = usePrinterTranslations();
  const [draft, setDraft] = useState<Draft>({ objects: project.objects, choices: project.choices });
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(draft);
  const dirty = useRef(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const inFlight = useRef(0);
  const failures = useRef(0);
  /** Set when a failed save should be tried again; a new object each time, so the next wait starts. */
  const [retry, setRetry] = useState<{ after: number } | null>(null);

  /** Saves what is not saved yet; rejects when that fails. */
  const flush = useCallback((): Promise<unknown> => {
    if (!dirty.current) return saving.current;
    dirty.current = false;
    inFlight.current += 1;
    // One after the other, so an older change never overwrites a newer one.
    saving.current = saving.current
      .catch(() => undefined)
      .then(() => saveProject(project.printerId, project.id, latest.current))
      .then(
        () => {
          inFlight.current -= 1;
          failures.current = 0;
          setRetry(null);
          setError(null);
        },
        (failure) => {
          inFlight.current -= 1;
          dirty.current = true;
          const after = RETRY_AFTER_MS[Math.min(failures.current, RETRY_AFTER_MS.length - 1)];
          failures.current += 1;
          setRetry(mayPass(failure) ? { after } : null);
          setError(errorText(failure, language));
          throw failure;
        },
      );
    return saving.current;
  }, [project.printerId, project.id, language]);

  const change = useCallback((patch: (current: Draft) => Partial<Draft>) => {
    latest.current = { ...latest.current, ...patch(latest.current) };
    dirty.current = true;
    setDraft(latest.current);
  }, []);

  /** Takes over what the server made of the plate, after a model was added. */
  const replace = useCallback((view: ProjectView) => {
    latest.current = { objects: view.objects, choices: view.choices };
    dirty.current = false;
    setRetry(null);
    setError(null);
    setDraft(latest.current);
  }, []);

  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => void flush().catch(() => undefined), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft, flush]);

  useEffect(() => {
    if (!retry) return;
    const timer = setTimeout(() => void flush().catch(() => undefined), retry.after);
    return () => clearTimeout(timer);
  }, [retry, flush]);

  // Leaving the page saves the last change.
  useEffect(() => () => void flush().catch(() => undefined), [flush]);

  // Reloading or closing the tab: ask first while something is not saved, and send it with a request that outlives the
  // page in case the person leaves all the same.
  useEffect(() => {
    const unsaved = () => dirty.current || inFlight.current > 0;
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      void flush().catch(() => undefined);
      event.preventDefault();
      event.returnValue = '';
    };
    const send = () => {
      if (unsaved())
        void saveProject(project.printerId, project.id, latest.current, { keepalive: true }).catch(() => undefined);
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', send);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', send);
    };
  }, [project.printerId, project.id, flush]);

  return { draft, change, replace, flush, error };
}
