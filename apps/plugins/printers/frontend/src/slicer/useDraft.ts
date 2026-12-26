// The plate and choices being edited, saved to the project a moment after the last change. Used by ProjectEditor.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PlateObject, ProjectView, SliceChoices } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { keepProject, trackSave } from './projectCache';
import { saveProject } from './slicerApi';

export interface Draft {
  objects: PlateObject[];
  choices: SliceChoices;
}

/** What the server has of this editor. */
export interface Saved {
  draft: Draft;
  /** The project's revision with this draft. */
  revision: string;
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
  const [saved, setSaved] = useState<Saved>({ draft, revision: project.revision });
  /** Why the last change is not saved. */
  const [failure, setFailure] = useState<unknown>(null);
  const latest = useRef(draft);
  const dirty = useRef(false);
  /** The last save, with the revision the project has since. */
  const saving = useRef(Promise.resolve(project.revision));
  const inFlight = useRef(0);
  const failures = useRef(0);
  /** Set when a failed save should be tried again; a new object each time, so the next wait starts. */
  const [retry, setRetry] = useState<{ after: number } | null>(null);

  const unsaved = useCallback(() => dirty.current || inFlight.current > 0, []);

  const keep = useCallback(
    (kept: Draft, view: ProjectView) => {
      setSaved({ draft: kept, revision: view.revision });
      keepProject(client, view);
    },
    [client],
  );

  /** Saves what is not saved yet and tells the revision then; rejects when that fails. */
  const flush = useCallback((): Promise<string> => {
    if (!dirty.current) return saving.current;
    dirty.current = false;
    inFlight.current += 1;
    // One after the other, so an older change never overwrites a newer one.
    saving.current = saving.current
      .catch(() => undefined)
      .then(async () => {
        const sent = latest.current;
        return { sent, view: await saveProject(printerId, id, sent) };
      })
      .then(
        ({ sent, view }) => {
          inFlight.current -= 1;
          failures.current = 0;
          setRetry(null);
          setFailure(null);
          keep(sent, view);
          return view.revision;
        },
        (reason) => {
          inFlight.current -= 1;
          // The next save is on its way already, with all there is.
          if (inFlight.current > 0) throw reason;
          dirty.current = true;
          const after = RETRY_AFTER_MS[Math.min(failures.current, RETRY_AFTER_MS.length - 1)];
          failures.current += 1;
          setRetry(mayPass(reason) ? { after } : null);
          setFailure(reason);
          throw reason;
        },
      );
    trackSave(id, saving.current);
    return saving.current;
  }, [keep, printerId, id]);

  const change = useCallback((patch: (current: Draft) => Partial<Draft>) => {
    latest.current = { ...latest.current, ...patch(latest.current) };
    dirty.current = true;
    setDraft(latest.current);
  }, []);

  /** Takes over the project as it was changed elsewhere in place of `shown`; false when that was edited meanwhile. */
  const take = (view: ProjectView, shown: Draft): boolean => {
    if (latest.current !== shown || inFlight.current > 0) return false;
    dirty.current = false;
    setRetry(null);
    setFailure(null);
    latest.current = { objects: view.objects, choices: view.choices };
    saving.current = Promise.resolve(view.revision);
    setDraft(latest.current);
    keep(latest.current, view);
    return true;
  };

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

  return {
    draft,
    change,
    saved,
    take,
    flush,
    error: failure ? errorText(failure, language) : null,
    /** What is shown cannot be saved as it is: a model in it may have been removed elsewhere. */
    isUnsavable: failure instanceof PrintersApiError && failure.code === 'invalid_project',
  };
}
