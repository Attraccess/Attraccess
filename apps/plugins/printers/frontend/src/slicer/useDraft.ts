// The plate and choices being edited, saved to the project a moment after the last change. Used by ProjectEditor.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { JobView, PlateObject, ProjectView, SliceChoices } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { jobKey, keepProject, trackSave } from './projectCache';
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
  const client = useQueryClient();
  const { printerId, id } = project;
  const [draft, setDraft] = useState<Draft>({ objects: project.objects, choices: project.choices });
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(draft);
  const dirty = useRef(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const inFlight = useRef(0);
  const failures = useRef(0);
  /** Set when a failed save should be tried again; a new object each time, so the next wait starts. */
  const [retry, setRetry] = useState<{ after: number } | null>(null);

  const unsaved = useCallback(() => dirty.current || inFlight.current > 0, []);

  /** Saves what is not saved yet; rejects when that fails. */
  const flush = useCallback((): Promise<unknown> => {
    if (!dirty.current) return saving.current;
    dirty.current = false;
    inFlight.current += 1;
    // One after the other, so an older change never overwrites a newer one.
    saving.current = saving.current
      .catch(() => undefined)
      .then(() => saveProject(printerId, id, latest.current))
      .then(
        (view) => {
          inFlight.current -= 1;
          failures.current = 0;
          setRetry(null);
          setError(null);
          keepProject(client, view);
          // Only the server knows whether the last slice still is one of what is stored now.
          const slice = client.getQueryData<{ job: JobView | null }>(jobKey(id));
          if (slice?.job) void client.invalidateQueries({ queryKey: jobKey(id) });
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
    trackSave(id, saving.current);
    return saving.current;
  }, [client, printerId, id, language]);

  const change = useCallback((patch: (current: Draft) => Partial<Draft>) => {
    latest.current = { ...latest.current, ...patch(latest.current) };
    dirty.current = true;
    setDraft(latest.current);
  }, []);

  /** The draft as the server has it, as JSON; null while something is not saved. */
  const stored = useCallback(() => (unsaved() ? null : JSON.stringify(latest.current)), [unsaved]);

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
  useEffect(
    () => () => {
      keepProject(client, { printerId, id, ...latest.current });
      void flush().catch(() => undefined);
    },
    [client, printerId, id, flush],
  );

  // Reloading or closing the tab: ask first while something is not saved, and send it with a request that outlives the
  // page in case the person leaves all the same.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      void flush().catch(() => undefined);
      event.preventDefault();
      event.returnValue = '';
    };
    const send = () => {
      if (unsaved()) void saveProject(printerId, id, latest.current, { keepalive: true }).catch(() => undefined);
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', send);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', send);
    };
  }, [printerId, id, flush, unsaved]);

  return { draft, change, stored, flush, error };
}
